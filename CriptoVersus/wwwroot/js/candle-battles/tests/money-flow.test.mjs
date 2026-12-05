import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMoneyFlowBuffer,
  inspectMoneyFlowBuffer,
  isValidMarketSymbol,
  normalizeMarketSymbol,
  receiveMoneyFlowBatch,
  resetMoneyFlowBuffer,
} from '../../dist/candle-battles/money-flow.js';

globalThis.performance ??= { now: () => 0 };
globalThis.document ??= { dispatchEvent() {} };
globalThis.CustomEvent ??= class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } };

const batch = (sequence, matchId = 12, symbol = 'BTCUSDT') => ({
  matchId, symbol, sequence, windowStartUtc: '2026-01-01T00:00:00Z', windowEndUtc: '2026-01-01T00:00:00.250Z',
  eventTimeUtc: '2026-01-01T00:00:00.100Z', receivedAtUtc: '2026-01-01T00:00:00.100Z', publishedAtUtc: '2026-01-01T00:00:00.100Z',
  tradeCount: 1, totalBaseQuantity: '1', takerBuyBaseQuantity: '1', takerSellBaseQuantity: '0', takerBuyQuote: '100',
  takerSellQuote: '0', netQuote: '100', firstPrice: '100', lastPrice: '100', highPrice: '100', lowPrice: '100', isPartial: false
});

test('money flow sequences are isolated per symbol in the same match', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(1, 12, 'BTCUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 12, 'ETHUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 12, 'BTCUSDT')), false);
  assert.deepEqual(getMoneyFlowBuffer(12).map(item => item.symbol), ['BTCUSDT', 'ETHUSDT']);
  const state = inspectMoneyFlowBuffer(12);
  assert.equal(state.symbolCount, 2);
  assert.equal(state.duplicates, 1);
});

test('money flow buffer deduplicates, marks gaps and stays bounded', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(1), 2), true);
  assert.equal(receiveMoneyFlowBatch(batch(1), 2), false);
  assert.equal(receiveMoneyFlowBatch(batch(3), 2), true);
  assert.equal(getMoneyFlowBuffer(12).length, 2);
  const state = inspectMoneyFlowBuffer(12);
  assert.equal(state.duplicates, 1);
  assert.equal(state.gaps, 1);
  assert.equal(getMoneyFlowBuffer(12)[1].isPartial, true);
});

test('stale out-of-order events never replace newer ones', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(5, 12, 'BTCUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(4, 12, 'BTCUSDT')), false);
  assert.equal(receiveMoneyFlowBatch(batch(2, 12, 'BTCUSDT')), false);
  assert.equal(receiveMoneyFlowBatch(batch(6, 12, 'BTCUSDT')), true);
  const buffered = getMoneyFlowBuffer(12);
  assert.deepEqual(buffered.map(item => item.sequence), [5, 6]);
  assert.equal(inspectMoneyFlowBuffer(12).duplicates, 2);
});

test('reconnect replays do not duplicate the visual stream', () => {
  resetMoneyFlowBuffer();
  for (let sequence = 1; sequence <= 3; sequence++) assert.equal(receiveMoneyFlowBatch(batch(sequence, 12, 'BTCUSDT')), true);
  for (let sequence = 1; sequence <= 3; sequence++) assert.equal(receiveMoneyFlowBatch(batch(sequence, 12, 'BTCUSDT')), false);
  assert.equal(getMoneyFlowBuffer(12).length, 3);
  assert.equal(inspectMoneyFlowBuffer(12).duplicates, 3);
});

test('gaps are tracked per symbol and do not cross-contaminate', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(1, 12, 'BTCUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 12, 'ETHUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(4, 12, 'BTCUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(2, 12, 'ETHUSDT')), true);
  const buffered = getMoneyFlowBuffer(12);
  assert.equal(buffered.find(item => item.symbol === 'BTCUSDT' && item.sequence === 4).isPartial, true);
  assert.equal(buffered.find(item => item.symbol === 'ETHUSDT' && item.sequence === 2).isPartial, false);
  assert.equal(inspectMoneyFlowBuffer(12).gaps, 1);
});

test('switching matches clears the previous state', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(7, 31, 'BTCUSDT')), true);
  resetMoneyFlowBuffer(31);
  assert.equal(getMoneyFlowBuffer(31).length, 0);
  assert.equal(inspectMoneyFlowBuffer(31).latestSequence, 0);
  assert.equal(receiveMoneyFlowBatch(batch(7, 31, 'BTCUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 32, 'ETHUSDT')), true);
  assert.equal(getMoneyFlowBuffer(32).length, 1);
  assert.equal(getMoneyFlowBuffer(31).length, 1);
});

test('buffer capacity is hard-bounded and drops oldest first', () => {
  resetMoneyFlowBuffer();
  for (let sequence = 1; sequence <= 6; sequence++) receiveMoneyFlowBatch(batch(sequence, 12, 'BTCUSDT'), 3);
  const buffered = getMoneyFlowBuffer(12);
  assert.equal(buffered.length, 3);
  assert.deepEqual(buffered.map(item => item.sequence), [4, 5, 6]);
  assert.equal(inspectMoneyFlowBuffer(12).dropped, 3);
});

const CHINESE_SYMBOL = '币安人生USDT';
const SECOND_UNICODE_SYMBOL = '悟空USDT';

test('Unicode and numeric-prefixed market symbols match the Worker/API/MCP contract and preserve original symbols', () => {
  resetMoneyFlowBuffer();
  for (const validSymbol of ['CKBUSDT', CHINESE_SYMBOL, SECOND_UNICODE_SYMBOL, '1000PEPEUSDT', '币安人生usdt']) {
    assert.equal(isValidMarketSymbol(validSymbol), true, `${validSymbol} must be accepted`);
  }
  for (const invalidSymbol of [
    null,
    undefined,
    '',
    'A',
    'A'.repeat(31),
    'BTC USDT',
    'BTCUSDT\n',
    '<BTCUSDT>',
    '../BTCUSDT',
    'BTCUSDT\u202e',
    'BTC\u{20000}USDT',
    'ckb-vs-币安人生',
  ]) {
    assert.equal(isValidMarketSymbol(invalidSymbol), false, `${String(invalidSymbol)} must be rejected`);
    assert.equal(receiveMoneyFlowBatch({ ...batch(1, 48131), symbol: invalidSymbol }), false);
  }

  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, 'CKBUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, CHINESE_SYMBOL)), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, '1000PEPEUSDT')), true);

  const buffered = getMoneyFlowBuffer(48131);
  assert.deepEqual(buffered.map(item => item.symbol), ['CKBUSDT', CHINESE_SYMBOL, '1000PEPEUSDT']);
  assert.equal(normalizeMarketSymbol('  ckbusdt '), 'CKBUSDT');
  assert.equal(normalizeMarketSymbol('币安人生usdt'), CHINESE_SYMBOL);
});

test('deduplication is case-insensitive per symbol across mixed ASCII, Unicode, and reconnect replays', () => {
  resetMoneyFlowBuffer();
  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, 'CKBUSDT')), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, CHINESE_SYMBOL)), true);
  assert.equal(receiveMoneyFlowBatch(batch(2, 48131, '币安人生usdt')), true);
  assert.equal(receiveMoneyFlowBatch(batch(2, 48131, CHINESE_SYMBOL)), false, 'same Unicode symbol sequence with different casing is deduplicated');
  assert.equal(receiveMoneyFlowBatch(batch(1, 48131, 'ckbusdt')), false);
  assert.equal(receiveMoneyFlowBatch(batch(4, 48131, CHINESE_SYMBOL)), true);

  const buffered = getMoneyFlowBuffer(48131);
  assert.equal(buffered.find(item => item.symbol === CHINESE_SYMBOL && item.sequence === 4).isPartial, true);
  assert.equal(buffered.find(item => item.symbol === 'CKBUSDT' && item.sequence === 1).isPartial, false);
  assert.equal(inspectMoneyFlowBuffer(48131).duplicates, 2);
  assert.equal(inspectMoneyFlowBuffer(48131).gaps, 1);

  // Two Unicode symbols remain completely isolated
  assert.equal(receiveMoneyFlowBatch(batch(1, 48132, CHINESE_SYMBOL)), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 48132, SECOND_UNICODE_SYMBOL)), true);
  assert.deepEqual(getMoneyFlowBuffer(48132).map(item => item.symbol), [CHINESE_SYMBOL, SECOND_UNICODE_SYMBOL]);
});

test('high-frequency opponent bursts never evict sparse ASCII or Unicode batches from the shared buffer', () => {
  resetMoneyFlowBuffer();
  // Sparse batches arrive before and between 100 burst batches from ALGOUSDT with capacity=32
  assert.equal(receiveMoneyFlowBatch(batch(1, 5001, 'SOXSBUSDT'), 32), true);
  assert.equal(receiveMoneyFlowBatch(batch(1, 5001, CHINESE_SYMBOL), 32), true);
  for (let seq = 1; seq <= 100; seq++) {
    assert.equal(receiveMoneyFlowBatch(batch(seq, 5001, 'ALGOUSDT'), 32), true);
    if (seq === 50) {
      assert.equal(receiveMoneyFlowBatch(batch(2, 5001, 'SOXSBUSDT'), 32), true);
      assert.equal(receiveMoneyFlowBatch(batch(2, 5001, CHINESE_SYMBOL), 32), true);
    }
  }

  const buffered = getMoneyFlowBuffer(5001);
  const bySymbol = new Map();
  for (const item of buffered) {
    bySymbol.set(item.symbol, [...(bySymbol.get(item.symbol) ?? []), item.sequence]);
  }
  assert.deepEqual(bySymbol.get('SOXSBUSDT'), [1, 2], 'low-volume ASCII asset keeps every batch');
  assert.deepEqual(bySymbol.get(CHINESE_SYMBOL), [1, 2], 'low-volume Unicode asset keeps every batch');
  assert.equal(bySymbol.get('ALGOUSDT').length, 32, 'high-volume asset stays bounded to capacity');
  assert.deepEqual(bySymbol.get('ALGOUSDT')[0], 69);
  assert.deepEqual(bySymbol.get('ALGOUSDT')[31], 100);
});
