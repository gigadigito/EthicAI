import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  encodeFrameBundleToMp4,
  parseCandleBattleArgs,
  runCandleBattleCapture,
  strictFrameCount
} from './capture-full-candle-battle.mjs';
import {
  buildCandleBattlePlan,
  packFrameBundle,
  unpackFrameBundle,
  validateCandleBattleMetadata
} from './candle-battle-planner.mjs';
import { runCommand } from '../arena-pressure/capture-media.mjs';

test('accepts only the exact integral MP4 frame count', () => {
  assert.equal(strictFrameCount(3600, 3600), 3600);
  for (const value of [undefined, null, NaN, Infinity, 3599.5, 0]) {
    assert.throws(() => strictFrameCount(value, 3600), /Invalid MP4 frame count/);
  }
  assert.throws(() => strictFrameCount(3599, 3600), /Expected 3600 frames/);
});

test('plans Candle Battle with unified 54x match window (0-100s) and 20s finale (100-120s)', () => {
  const plan = buildCandleBattlePlan({
    matchId: 46908,
    historicalDurationSeconds: 5400,
    historyPoints: 18,
    roundWindowSeconds: 100,
    finaleWindowSeconds: 20,
    segmentDurationSeconds: 10,
    width: 1280,
    height: 720,
    fps: 30,
    captureMode: 'auto',
    captureFps: 15,
    culture: 'pt',
    tailPadSeconds: 0.5
  });

  assert.equal(plan.replaySpeed, 54);
  assert.equal(plan.totalSegments, 12);
  assert.equal(plan.totalTargetFrames, 3600);
  assert.deepEqual(plan.segments.map(s => s.targetFrames), Array(12).fill(300));
  assert.ok(plan.segments.every(s => s.recordingDurationSeconds === 10.5));
  assert.ok(plan.segments.every(s => s.historicalSpeed === 54));

  // Segments 1..10 cover 0..100s -> 0..5400s historical
  assert.equal(plan.segments[0].phase, 'match');
  assert.equal(plan.segments[0].historicalStartSeconds, 0);
  assert.equal(plan.segments[0].historicalEndSeconds, 540);
  assert.equal(plan.segments[9].phase, 'match');
  assert.equal(plan.segments[9].historicalStartSeconds, 4860);
  assert.equal(plan.segments[9].historicalEndSeconds, 5400);

  // Segments 11..12 cover 100..120s -> finale with full history already completed
  assert.equal(plan.segments[10].phase, 'finale');
  assert.equal(plan.segments[10].historicalStartSeconds, 5400);
  assert.equal(plan.segments[10].historicalEndSeconds, 5400);
  assert.equal(plan.segments[11].phase, 'finale');
  assert.equal(plan.segments[11].isFinalSegment, true);
  assert.equal(plan.segments[11].historicalStartSeconds, 5400);
  assert.equal(plan.segments[11].historicalEndSeconds, 5400);

  const plan5s = buildCandleBattlePlan({
    matchId: 46908,
    historicalDurationSeconds: 5400,
    historyPoints: 18,
    segmentDurationSeconds: 5
  });
  assert.equal(plan5s.totalSegments, 24);
  assert.deepEqual(plan5s.segments.map(s => s.targetFrames), Array(24).fill(150));
});

test('validates metadata and parses CLI capture flags', () => {
  const meta = validateCandleBattleMetadata({
    found: true,
    isFinished: true,
    historyPoints: 18,
    historicalDurationSeconds: 5400,
    leftSymbol: 'SOXLBUSDT',
    rightSymbol: 'LTCUSDT',
    officialScore: { left: 8, right: 10 }
  });
  assert.equal(meta.historicalDurationSeconds, 5400);
  assert.deepEqual(meta.officialScore, { left: 8, right: 10 });

  const args = parseCandleBattleArgs([
    '--match-id', '46908',
    '--culture', 'pt',
    '--capture-mode', 'frames',
    '--capture-fps', '20',
    '--segment-duration', '5',
    '--max-segments', '2',
    '--keep-intermediates'
  ]);
  assert.equal(args.matchId, 46908);
  assert.equal(args.captureMode, 'frames');
  assert.equal(args.captureFps, 20);
  assert.equal(args.segmentDurationSeconds, 5);
  assert.equal(args.maxSegments, 2);
  assert.equal(args.keepIntermediates, true);
});

test('packs and unpacks CBFR frame bundles safely', () => {
  const f1 = Buffer.from([0xff, 0xd8, 0x01, 0x02]);
  const f2 = Buffer.from([0xff, 0xd8, 0x03, 0x04, 0x05]);
  const packed = packFrameBundle({ captureFps: 15, width: 1280, height: 720 }, [f1, f2]);
  const unpacked = unpackFrameBundle(packed);
  assert.equal(unpacked.header.captureFps, 15);
  assert.equal(unpacked.header.capturedFrames, 2);
  assert.deepEqual(unpacked.frames, [f1, f2]);

  assert.throws(() => unpackFrameBundle(Buffer.from('NOPE12345678')), /magic/);
  assert.throws(() => unpackFrameBundle(packed.subarray(0, packed.length - 1)), /Truncated/);
});

test('Browserless endpoints preserve authentication query parameters', async () => {
  const source = await readFile(new URL('./capture-full-candle-battle.mjs', import.meta.url), 'utf8');
  assert.match(source, /new URL\(browserlessBaseUrl\.href\)/);
  assert.doesNotMatch(source, /new URL\('\/(?:function|screencast)'\s*,\s*browserlessBaseUrl\)/);
});

async function makeDistinctJpegFrames(count, width = 320, height = 180) {
  const frames = [];
  for (let i = 0; i < count; i++) {
    const color = `0x${((40 + i * 12) % 250).toString(16).padStart(2, '0')}60a0`;
    const res = await new Promise((resolvePromise, rejectPromise) => {
      import('node:child_process').then(({ spawn }) => {
        const child = spawn('ffmpeg', [
          '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', `color=c=${color}:s=${width}x${height}:d=0.1`,
          '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1'
        ], { windowsHide: true });
        const chunks = [];
        child.stdout.on('data', c => chunks.push(c));
        child.on('error', rejectPromise);
        child.on('close', code => code === 0 ? resolvePromise(Buffer.concat(chunks)) : rejectPromise(new Error(`ffmpeg exited ${code}`)));
      });
    });
    frames.push(res);
  }
  return frames;
}

test('encodes CBFR frame bundle to H.264 MP4 and orchestrates fallback and resume', async () => {
  const root = await mkdtemp(join(tmpdir(), 'cb-capture-test-'));
  try {
    const jpegFrames = await makeDistinctJpegFrames(15);
    const bundle = packFrameBundle({ captureFps: 15, width: 1280, height: 720 }, jpegFrames);

    // 1. Direct encodeFrameBundleToMp4 verification with real ffmpeg/ffprobe
    const directMp4 = join(root, 'direct.mp4');
    const encoded = await encodeFrameBundleToMp4({
      bundleBuffer: bundle,
      outputPath: directMp4,
      width: 1280,
      height: 720,
      fps: 30,
      captureFps: 15,
      exactFrames: 30,
      expectedDuration: 1
    });
    assert.equal(encoded.capturedFrames, 15);
    assert.equal(encoded.capturedUniqueFrames, 15);
    assert.equal(encoded.realCaptureFps, 15);
    assert.equal(encoded.mp4Validation.frames, 30);
    assert.equal(encoded.mp4Validation.stream.codec_name, 'h264');

    // 2. Full orchestrator in auto mode: segment 1 falls back from frames->screencast, segment 2 uses frames
    let seg1FrameAttempts = 0;
    const sampleWebm = join(root, 'sample.webm');
    await runCommand('ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=0x224466:s=1280x720:d=10.5:r=10',
      '-c:v', 'libvpx', '-b:v', '400k', '-f', 'webm', sampleWebm
    ]);
    const webmBytes = await readFile(sampleWebm);

    const report = await runCandleBattleCapture({
      matchId: 46908,
      culture: 'pt',
      outputRoot: join(root, 'out1'),
      runId: 'testrun01',
      maxSegments: 2,
      maxRetries: 0,
      captureMode: 'auto',
      captureFps: 15,
      keepIntermediates: true,
      fetchMetadata: async () => ({
        found: true,
        isFinished: true,
        historyPoints: 18,
        historicalDurationSeconds: 5400,
        leftSymbol: 'SOXLBUSDT',
        rightSymbol: 'LTCUSDT',
        officialScore: { left: 8, right: 10 },
        supportsSegmentedCapture: true
      }),
      captureSegmentFrames: async ({ segment }) => {
        if (segment.index === 1) {
          seg1FrameAttempts++;
          const err = new Error('Budget exhausted');
          err.code = 'FRAME_CAPTURE_BUDGET_EXHAUSTED';
          throw err;
        }
        const frames150 = Array.from({ length: 150 }, (_, i) => jpegFrames[i % jpegFrames.length]);
        return packFrameBundle({ captureFps: 15, width: 1280, height: 720 }, frames150);
      },
      captureSegmentWebm: async ({ outputWebmPartialPath }) => {
        const { writeFile } = await import('node:fs/promises');
        await writeFile(outputWebmPartialPath, webmBytes, { flag: 'wx' });
      }
    });

    assert.equal(seg1FrameAttempts, 1);
    assert.equal(report.kind, 'candle-battle');
    assert.equal(report.timeline.historicalSpeed, 54);
    assert.equal(report.timeline.roundWindowSeconds, 100);
    assert.equal(report.timeline.finaleWindowSeconds, 20);
    assert.equal(report.finalFrames, 600);
    assert.equal(report.captureModeRequested, 'auto');
    assert.equal(report.captureModeUsed, 'screencast+frames');
    assert.equal(report.segments[0].captureMode, 'screencast');
    assert.equal(report.segments[1].captureMode, 'frames');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
