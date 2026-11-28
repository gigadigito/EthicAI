import test from 'node:test';
import assert from 'node:assert/strict';
import {
  candleBattleBrowserlessFunction,
  candleBattleDeterministicFramesFunction,
  candleBattleMetadataFunction
} from './browserless-video-function.mjs';

test('exports syntactically valid Browserless v1 functions for metadata, screencast, and deterministic frames', () => {
  for (const fnSource of [candleBattleBrowserlessFunction, candleBattleMetadataFunction, candleBattleDeterministicFramesFunction]) {
    const mod = { exports: null };
    new Function('module', fnSource)(mod);
    assert.equal(typeof mod.exports, 'function');
    assert.doesNotMatch(fnSource, /setExtraHTTPHeaders/);
  }
  assert.match(candleBattleBrowserlessFunction, /startScreencast\(\)/);
  assert.match(candleBattleBrowserlessFunction, /stopScreencast\(\)/);
});

test('restricts navigation to the protected Candle Battle route and blocks non-capture third-party scripts', () => {
  for (const fnSource of [candleBattleBrowserlessFunction, candleBattleDeterministicFramesFunction]) {
    assert.match(fnSource, /tv\\\/candle-battle/);
    assert.match(fnSource, /X-Arena-Capture-Key/);
    assert.match(fnSource, /request\.abort/);
    assert.match(fnSource, /googletagmanager\.com/);
    assert.match(fnSource, /challenges\.cloudflare\.com/);
  }
});

test('requires the versioned segmented contract and bounded visual preparation', () => {
  assert.match(candleBattleBrowserlessFunction, /contract\.version!==2/);
  assert.match(candleBattleBrowserlessFunction, /prepareSegment/);
  assert.match(candleBattleBrowserlessFunction, /visual_preparation/);
  assert.match(candleBattleBrowserlessFunction, /isFinalSegment/);
});

test('does not require completed state for intermediate segments', () => {
  assert.doesNotMatch(candleBattleBrowserlessFunction, /final\.state\s*!==\s*['"]completed/);
  assert.match(candleBattleBrowserlessFunction, /segment\.isFinalSegment&&/);
  assert.match(candleBattleDeterministicFramesFunction, /segment\.isFinalSegment&&/);
});

test('deterministic frame function steps via stepTo, captures via CDP, and returns CBFR bundle', () => {
  assert.match(candleBattleDeterministicFramesFunction, /deterministicFrameStep/);
  assert.match(candleBattleDeterministicFramesFunction, /stepTo/);
  assert.match(candleBattleDeterministicFramesFunction, /Page\.captureScreenshot/);
  assert.match(candleBattleDeterministicFramesFunction, /fromSurface:true/);
  assert.match(candleBattleDeterministicFramesFunction, /CBFR/);
  assert.match(candleBattleDeterministicFramesFunction, /type:'application\/octet-stream'/);
});

test('returns the Browserless v1 JSON contract with compatible duration metadata', () => {
  assert.match(candleBattleMetadataFunction, /type:'application\/json'/);
  for (const field of ['historicalDurationSeconds', 'durationSeconds', 'historySpanSeconds', 'supportsSegmentedCapture', 'supportsDeterministicFrameStep']) {
    assert.match(candleBattleMetadataFunction, new RegExp(field));
  }
});
