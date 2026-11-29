import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  deduplicateAndScheduleAudioEvents,
  loadProjectAudioAssets,
  muxArcadeTurboVideoWithAudio,
  renderArcadeTurboAudioTrack,
  validateArcadeTurboAudio,
} from '../../../../tools/candle-battles/arcade-turbo-audio-engine.mjs';

const execFileAsync = promisify(execFile);

test('deduplicateAndScheduleAudioEvents enforces ID deduplication and polyphony limits', () => {
  const raw = [
    { id: 'c1', type: 'combat_punch', layer: 'combat', videoTimeSeconds: 1.0, volume: 0.9, priority: 9, pan: 0 },
    { id: 'c1', type: 'combat_punch', layer: 'combat', videoTimeSeconds: 1.0, volume: 0.9, priority: 9, pan: 0 },
    // Flood simultaneous combat events at 1.05s to trigger polyphony cap (maxVoicesPerLayer = 3)
    { id: 'c2', type: 'combat_score', layer: 'combat', videoTimeSeconds: 1.05, volume: 0.8, priority: 8, pan: -0.2 },
    { id: 'c3', type: 'combat_combo', layer: 'combat', videoTimeSeconds: 1.06, volume: 0.8, priority: 8, pan: 0.2 },
    { id: 'c4', type: 'combat_dash', layer: 'combat', videoTimeSeconds: 1.07, volume: 0.5, priority: 3, pan: 0 },
    { id: 'out_of_range', type: 'combat_victory', layer: 'combat', videoTimeSeconds: 120.5, volume: 0.9, priority: 10, pan: 0 },
  ];

  const { events, stats } = deduplicateAndScheduleAudioEvents(raw, {
    totalDurationSeconds: 120,
    maxVoicesPerLayer: 3,
    maxTotalSfxVoices: 6,
  });

  assert.equal(stats.duplicateIdsSuppressed, 1);
  assert.equal(stats.polyphonyDropped, 1);
  assert.equal(events.some((e) => e.id === 'c4'), false, 'lowest priority colliding event should be dropped');
  assert.equal(events.some((e) => e.id === 'out_of_range'), false);
  assert.equal(events.filter((e) => e.id === 'c1').length, 1);
});

test('arcade-turbo-audio-engine loads WAV assets, masters 3 layers with loudnorm, muxes MP4, and fails closed on silent/missing tracks', async () => {
  const assets = await loadProjectAudioAssets();
  assert.ok(assets.has('music_arena_loop_132bpm.wav'), 'project arena loop music WAV must be resolved');
  assert.ok(assets.has('sfx_punch_impact.wav'), 'project punch WAV must be resolved');
  assert.ok(assets.has('sfx_buy_green.wav'), 'project buy WAV must be resolved');
  assert.ok(assets.has('sfx_sell_red.wav'), 'project sell WAV must be resolved');

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'arcade-turbo-audio-test-'));
  try {
    const silentVideo = path.join(tmpDir, 'silent-video.mp4');
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner',
      '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=5',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an',
      silentVideo,
    ]);

    const timelineEvents = [
      { id: 'mf:bag:1', type: 'money_flow_positive', layer: 'money_flow', videoTimeSeconds: 0.3, volume: 0.75, priority: 6, pan: -0.4 },
      { id: 'mf:a1:enter', type: 'angel_enter', layer: 'money_flow', videoTimeSeconds: 0.6, volume: 0.80, priority: 7, pan: -0.4 },
      { id: 'mf:a1:grab', type: 'angel_grab', layer: 'money_flow', videoTimeSeconds: 0.9, volume: 0.85, priority: 8, pan: -0.4 },
      { id: 'mf:d1:emerge', type: 'demon_emerge', layer: 'money_flow', videoTimeSeconds: 1.4, volume: 0.80, priority: 7, pan: 0.4 },
      { id: 'mf:d1:grab', type: 'demon_grab', layer: 'money_flow', videoTimeSeconds: 1.8, volume: 0.85, priority: 8, pan: 0.4 },
      { id: 'c1', type: 'combat_punch', layer: 'combat', videoTimeSeconds: 2.3, volume: 0.92, priority: 9, pan: 0.1 },
      { id: 'finale:KNOCKOUT', type: 'combat_ko', layer: 'combat', videoTimeSeconds: 3.1, volume: 1.0, priority: 10, pan: 0.3 },
      { id: 'finale:VICTORY_CELEBRATION', type: 'combat_victory', layer: 'combat', videoTimeSeconds: 3.6, volume: 0.95, priority: 10, pan: -0.3 },
    ];

    const audioOut = path.join(tmpDir, 'master.m4a');
    const rendered = await renderArcadeTurboAudioTrack({
      events: timelineEvents,
      workDir: path.join(tmpDir, 'work'),
      outputAudioPath: audioOut,
      totalDurationSeconds: 5,
      roundWindowSeconds: 3,
    });

    const finalMp4 = path.join(tmpDir, 'final.mp4');
    await muxArcadeTurboVideoWithAudio({ videoPath: silentVideo, audioPath: audioOut, outputPath: finalMp4 });

    const validation = await validateArcadeTurboAudio({
      mp4Path: finalMp4,
      timelineAudit: rendered.stats,
      expectedDurationSeconds: 5,
      requireCollectors: true,
    });

    assert.equal(validation.valid, true);
    assert.equal(validation.codec, 'aac');
    assert.equal(validation.sampleRate, 48000);
    assert.equal(validation.channels, 2);
    assert.ok(validation.integratedLufs >= -19.0 && validation.integratedLufs <= -13.0, `LUFS=${validation.integratedLufs}`);
    assert.ok(validation.truePeakDbtp <= -0.5, `TP=${validation.truePeakDbtp}`);

    // Fail-closed check: silent / near-silent audio must be rejected
    const muteMp4 = path.join(tmpDir, 'mute.mp4');
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner',
      '-i', silentVideo,
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=5',
      '-af', 'volume=-65dB',
      '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k', '-shortest',
      muteMp4,
    ]);
    await assert.rejects(
      () => validateArcadeTurboAudio({ mp4Path: muteMp4, timelineAudit: rendered.stats, expectedDurationSeconds: 5, requireCollectors: true }),
      /silence|loudness|low_bitrate/i,
    );

    // Fail-closed check: missing angel/demon events must be rejected when requireCollectors=true
    await assert.rejects(
      () => validateArcadeTurboAudio({
        mp4Path: finalMp4,
        timelineAudit: { combatEvents: 2, finaleEvents: 1, moneyFlowEvents: 1, angelEvents: 0, demonEvents: 1 },
        expectedDurationSeconds: 5,
        requireCollectors: true,
      }),
      /angel_events/i,
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
