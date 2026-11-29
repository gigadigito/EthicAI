import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const AUDIO_SAMPLE_RATE = 48000;
export const AUDIO_CHANNELS = 2;
export const TARGET_INTEGRATED_LUFS = -16.0;
export const TARGET_TRUE_PEAK_DBTP = -1.0;
export const TARGET_LRA = 11.0;

const DEFAULT_MIN_TYPE_GAP = {
    combat_dash: 0.28,
    combat_punch: 0.25,
    combat_heavy_hit: 0.30,
    combat_dodge: 0.30,
    combat_block_fall: 0.30,
    combat_block_lock: 0.22,
    angel_enter: 0.35,
    angel_approach: 0.35,
    angel_grab: 0.30,
    angel_coin_reward: 0.30,
    angel_ascend: 0.40,
    demon_emerge: 0.40,
    demon_approach: 0.35,
    demon_grab: 0.30,
    demon_carry: 0.40,
    demon_vanish: 0.40,
    money_flow_positive: 0.42,
    money_flow_negative: 0.42,
    money_flow_surge: 0.55,
};

function runProcess(command, args, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
        execFile(command, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                const detail = stderr?.trim() || stdout?.trim() || error.message;
                reject(new Error(`${command} failed: ${detail}`));
                return;
            }
            resolve({ stdout: stdout ?? '', stderr: stderr ?? '' });
        });
    });
}

export function resolveAudioAssetsDir(explicitDir) {
    const candidates = [
        explicitDir,
        process.env.CANDLE_BATTLE_AUDIO_ASSETS_DIR,
        path.resolve(__dirname, '../../wwwroot/games/candle-battles/assets/audio'),
        path.resolve(__dirname, './assets/audio'),
        '/home/admin/stacks/criptoversus-web/src/CriptoVersus/wwwroot/games/candle-battles/assets/audio',
    ].filter(Boolean);

    for (const candidate of candidates) {
        if (existsSync(candidate)) {
            return candidate;
        }
    }
    return null;
}

/**
 * Parses uncompressed PCM WAV (8/16/24/32-bit, any sample rate, mono/stereo)
 * and resamples cleanly into 48 kHz stereo Float32 { left, right }.
 */
export function parseAndResampleWav(buffer, targetSampleRate = AUDIO_SAMPLE_RATE) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
        throw new Error('wav_buffer_too_small');
    }
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
        throw new Error('wav_invalid_riff_header');
    }

    let offset = 12;
    let audioFormat = 1;
    let channels = 1;
    let sampleRate = 22050;
    let bitsPerSample = 16;
    let dataStart = -1;
    let dataSize = 0;

    while (offset + 8 <= buffer.length) {
        const chunkId = buffer.toString('ascii', offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        const bodyStart = offset + 8;
        if (chunkId === 'fmt ') {
            audioFormat = buffer.readUInt16LE(bodyStart);
            channels = buffer.readUInt16LE(bodyStart + 2);
            sampleRate = buffer.readUInt32LE(bodyStart + 4);
            bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
        } else if (chunkId === 'data') {
            dataStart = bodyStart;
            dataSize = Math.min(chunkSize, buffer.length - bodyStart);
            break;
        }
        offset = bodyStart + chunkSize + (chunkSize % 2);
    }

    if (audioFormat !== 1 && audioFormat !== 3) {
        throw new Error(`wav_unsupported_format:${audioFormat}`);
    }
    if (dataStart < 0 || dataSize <= 0 || channels <= 0 || sampleRate <= 0) {
        throw new Error('wav_missing_data_chunk');
    }

    const bytesPerSample = Math.max(1, bitsPerSample / 8);
    const frameCount = Math.floor(dataSize / (bytesPerSample * channels));
    const srcLeft = new Float32Array(frameCount);
    const srcRight = new Float32Array(frameCount);

    const readNormalizedSample = (pos) => {
        if (audioFormat === 3 && bitsPerSample === 32) {
            return Math.max(-1, Math.min(1, buffer.readFloatLE(pos)));
        }
        if (bitsPerSample === 16) {
            return buffer.readInt16LE(pos) / 32768;
        }
        if (bitsPerSample === 24) {
            const b0 = buffer[pos];
            const b1 = buffer[pos + 1];
            const b2 = buffer[pos + 2];
            let val = b0 | (b1 << 8) | (b2 << 16);
            if (val & 0x800000) val |= ~0xffffff;
            return val / 8388608;
        }
        if (bitsPerSample === 32) {
            return buffer.readInt32LE(pos) / 2147483648;
        }
        return (buffer[pos] - 128) / 128;
    };

    for (let i = 0; i < frameCount; i++) {
        const framePos = dataStart + i * channels * bytesPerSample;
        const l = readNormalizedSample(framePos);
        const r = channels > 1 ? readNormalizedSample(framePos + bytesPerSample) : l;
        srcLeft[i] = l;
        srcRight[i] = r;
    }

    if (sampleRate === targetSampleRate) {
        return { left: srcLeft, right: srcRight, sampleRate: targetSampleRate };
    }

    const outFrames = Math.max(1, Math.round((frameCount * targetSampleRate) / sampleRate));
    const left = new Float32Array(outFrames);
    const right = new Float32Array(outFrames);
    const ratio = sampleRate / targetSampleRate;

    for (let i = 0; i < outFrames; i++) {
        const srcPos = i * ratio;
        const idx = Math.floor(srcPos);
        const frac = srcPos - idx;
        const nextIdx = Math.min(frameCount - 1, idx + 1);
        left[i] = srcLeft[idx] + (srcLeft[nextIdx] - srcLeft[idx]) * frac;
        right[i] = srcRight[idx] + (srcRight[nextIdx] - srcRight[idx]) * frac;
    }

    return { left, right, sampleRate: targetSampleRate };
}

export async function loadProjectAudioAssets(assetsDir = resolveAudioAssetsDir()) {
    const filenames = [
        'music_arena_loop_132bpm.wav',
        'sfx_punch_impact.wav',
        'sfx_dash.wav',
        'sfx_block_fall.wav',
        'sfx_block_lock.wav',
        'sfx_score_point.wav',
        'sfx_combo.wav',
        'sfx_draw.wav',
        'sfx_line_complete.wav',
        'sfx_candle_destroy.wav',
        'sfx_big_win.wav',
        'sfx_buy_green.wav',
        'sfx_sell_red.wav',
    ];

    const loaded = new Map();
    if (!assetsDir) {
        return loaded;
    }

    for (const file of filenames) {
        const sub = file.startsWith('music_') ? 'music' : 'sfx';
        const candidates = [
            path.join(assetsDir, sub, file),
            path.join(assetsDir, file),
        ];
        const fullPath = candidates.find((p) => existsSync(p));
        if (!fullPath) continue;
        const raw = await fs.readFile(fullPath);
        loaded.set(file, parseAndResampleWav(raw, AUDIO_SAMPLE_RATE));
    }
    return loaded;
}

function createStereoBuffer(durationSeconds, sampleRate = AUDIO_SAMPLE_RATE) {
    const frames = Math.max(1, Math.round(durationSeconds * sampleRate));
    return {
        left: new Float32Array(frames),
        right: new Float32Array(frames),
        sampleRate,
    };
}

function mixClip(target, clip, gain = 1.0, startSample = 0) {
    const len = Math.min(clip.left.length, target.left.length - startSample);
    for (let i = 0; i < len; i++) {
        if (startSample + i < 0) continue;
        target.left[startSample + i] += clip.left[i] * gain;
        target.right[startSample + i] += clip.right[i] * gain;
    }
}

function trimAndNormalizeClip(clip, targetPeak = 0.88) {
    let peak = 0;
    for (let i = 0; i < clip.left.length; i++) {
        const a = Math.abs(clip.left[i]);
        const b = Math.abs(clip.right[i]);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
    }
    if (peak > 1e-6) {
        const scale = targetPeak / peak;
        for (let i = 0; i < clip.left.length; i++) {
            clip.left[i] *= scale;
            clip.right[i] *= scale;
        }
    }
    return clip;
}

function deterministicNoise(seed) {
    let state = (seed >>> 0) || 1337;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return (state / 0xffffffff) * 2 - 1;
    };
}

function oscTriangle(phase) {
    const p = phase - Math.floor(phase);
    return 1 - 4 * Math.abs(Math.round(p - 0.25) - (p - 0.25));
}

function synthSweepTone(clip, {
    startSec = 0,
    durationSec = 0.25,
    startFreq,
    endFreq,
    waveform = 'sine',
    gain = 0.5,
    attackSec = 0.008,
    releaseSec = 0.06,
    detuneCents = 0,
}) {
    const sr = clip.sampleRate;
    const startIdx = Math.max(0, Math.round(startSec * sr));
    const count = Math.min(clip.left.length - startIdx, Math.round(durationSec * sr));
    const detune = Math.pow(2, detuneCents / 1200);
    let phase = 0;
    for (let i = 0; i < count; i++) {
        const t = i / sr;
        const progress = count > 1 ? i / (count - 1) : 1;
        const freq = (startFreq + (endFreq - startFreq) * progress) * detune;
        phase += freq / sr;
        const raw = waveform === 'triangle'
            ? oscTriangle(phase)
            : waveform === 'saw'
                ? 2 * (phase - Math.floor(phase)) - 1
                : waveform === 'square'
                    ? (phase - Math.floor(phase) < 0.5 ? 0.65 : -0.65)
                    : Math.sin(phase * Math.PI * 2);

        const attEnv = attackSec > 0 ? Math.min(1, t / attackSec) : 1;
        const relEnv = releaseSec > 0 ? Math.min(1, Math.max(0, (durationSec - t) / releaseSec)) : 1;
        const env = attEnv * Math.pow(relEnv, 1.35);
        const s = raw * gain * env;
        clip.left[startIdx + i] += s;
        clip.right[startIdx + i] += s;
    }
}

function synthWingFlutter(clip, { startSec = 0, durationSec = 0.36, gain = 0.32, rateHz = 18, bright = true, seed = 42 }) {
    const sr = clip.sampleRate;
    const startIdx = Math.max(0, Math.round(startSec * sr));
    const count = Math.min(clip.left.length - startIdx, Math.round(durationSec * sr));
    const rand = deterministicNoise(seed);
    let lpL = 0;
    let lpR = 0;
    let hpPrev = 0;
    const alpha = bright ? 0.24 : 0.09;
    for (let i = 0; i < count; i++) {
        const t = i / sr;
        const n = rand();
        lpL = lpL + alpha * (n - lpL);
        const band = bright ? (lpL - hpPrev * 0.65) : lpL;
        hpPrev = lpL;
        lpR = lpR + alpha * (rand() - lpR);
        const mod = 0.45 + 0.55 * Math.pow(Math.abs(Math.sin(Math.PI * rateHz * t)), 1.4);
        const env = Math.min(1, t / 0.035) * Math.min(1, Math.max(0, (durationSec - t) / 0.08));
        clip.left[startIdx + i] += band * gain * mod * env;
        clip.right[startIdx + i] += (bright ? lpR : lpL) * gain * mod * env;
    }
}

export function buildSoundBank(assets) {
    const bank = new Map();
    const assetOrSynth = (name, fallbackBuilder) => {
        const loaded = assets.get(name);
        if (loaded) {
            const copy = {
                left: new Float32Array(loaded.left),
                right: new Float32Array(loaded.right),
                sampleRate: loaded.sampleRate,
            };
            return trimAndNormalizeClip(copy, 0.85);
        }
        return trimAndNormalizeClip(fallbackBuilder(), 0.85);
    };

    // Combat cues
    bank.set('combat_dash', assetOrSynth('sfx_dash.wav', () => {
        const c = createStereoBuffer(0.28);
        synthWingFlutter(c, { durationSec: 0.25, gain: 0.5, rateHz: 6, bright: true, seed: 101 });
        synthSweepTone(c, { startFreq: 380, endFreq: 140, durationSec: 0.22, waveform: 'triangle', gain: 0.45 });
        return c;
    }));

    bank.set('combat_punch', assetOrSynth('sfx_punch_impact.wav', () => {
        const c = createStereoBuffer(0.30);
        synthSweepTone(c, { startFreq: 210, endFreq: 52, durationSec: 0.22, waveform: 'triangle', gain: 0.8, attackSec: 0.003 });
        synthWingFlutter(c, { durationSec: 0.14, gain: 0.4, rateHz: 1, bright: true, seed: 102 });
        return c;
    }));

    bank.set('combat_heavy_hit', (() => {
        const base = assets.get('sfx_punch_impact.wav');
        const c = createStereoBuffer(0.42);
        if (base) mixClip(c, base, 0.78, 0);
        synthSweepTone(c, { startFreq: 125, endFreq: 38, durationSec: 0.34, waveform: 'triangle', gain: 0.72, attackSec: 0.002 });
        synthSweepTone(c, { startFreq: 320, endFreq: 95, durationSec: 0.14, waveform: 'saw', gain: 0.28, attackSec: 0.002 });
        return trimAndNormalizeClip(c, 0.90);
    })());

    bank.set('combat_dodge', (() => {
        const c = createStereoBuffer(0.24);
        synthSweepTone(c, { startFreq: 680, endFreq: 240, durationSec: 0.20, waveform: 'sine', gain: 0.48, attackSec: 0.006 });
        synthWingFlutter(c, { durationSec: 0.20, gain: 0.25, rateHz: 9, bright: true, seed: 103 });
        return trimAndNormalizeClip(c, 0.78);
    })());

    bank.set('combat_block_fall', assetOrSynth('sfx_block_fall.wav', () => {
        const c = createStereoBuffer(0.35);
        synthSweepTone(c, { startFreq: 520, endFreq: 190, durationSec: 0.30, waveform: 'triangle', gain: 0.45 });
        return c;
    }));

    bank.set('combat_block_lock', assetOrSynth('sfx_block_lock.wav', () => {
        const c = createStereoBuffer(0.19);
        synthSweepTone(c, { startFreq: 260, endFreq: 260, durationSec: 0.10, waveform: 'square', gain: 0.38, attackSec: 0.002 });
        synthSweepTone(c, { startSec: 0.05, startFreq: 390, endFreq: 390, durationSec: 0.10, waveform: 'triangle', gain: 0.42, attackSec: 0.002 });
        return c;
    }));

    bank.set('combat_score', assetOrSynth('sfx_score_point.wav', () => {
        const c = createStereoBuffer(0.47);
        synthSweepTone(c, { startSec: 0.0, startFreq: 523.25, endFreq: 523.25, durationSec: 0.15, waveform: 'square', gain: 0.32 });
        synthSweepTone(c, { startSec: 0.09, startFreq: 659.25, endFreq: 659.25, durationSec: 0.16, waveform: 'square', gain: 0.32 });
        synthSweepTone(c, { startSec: 0.18, startFreq: 783.99, endFreq: 783.99, durationSec: 0.24, waveform: 'triangle', gain: 0.45 });
        return c;
    }));

    bank.set('combat_combo', assetOrSynth('sfx_combo.wav', () => {
        const c = createStereoBuffer(0.68);
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
            synthSweepTone(c, { startSec: idx * 0.09, startFreq: freq, endFreq: freq * 1.02, durationSec: 0.24, waveform: 'triangle', gain: 0.4 });
        });
        return c;
    }));

    bank.set('combat_draw', assetOrSynth('sfx_draw.wav', () => {
        const c = createStereoBuffer(0.65);
        synthSweepTone(c, { startSec: 0.0, startFreq: 392.0, endFreq: 370.0, durationSec: 0.45, waveform: 'triangle', gain: 0.45 });
        return c;
    }));

    bank.set('combat_round_end', assetOrSynth('sfx_line_complete.wav', () => {
        const c = createStereoBuffer(0.85);
        synthSweepTone(c, { startSec: 0.0, startFreq: 440, endFreq: 440, durationSec: 0.22, waveform: 'triangle', gain: 0.42 });
        synthSweepTone(c, { startSec: 0.18, startFreq: 554.37, endFreq: 554.37, durationSec: 0.24, waveform: 'triangle', gain: 0.42 });
        synthSweepTone(c, { startSec: 0.36, startFreq: 659.25, endFreq: 659.25, durationSec: 0.42, waveform: 'triangle', gain: 0.48 });
        return c;
    }));

    bank.set('combat_finisher_charge', (() => {
        const c = createStereoBuffer(1.10);
        synthSweepTone(c, { startSec: 0, startFreq: 196, endFreq: 784, durationSec: 1.05, waveform: 'saw', gain: 0.28, attackSec: 0.04, releaseSec: 0.12 });
        synthSweepTone(c, { startSec: 0, startFreq: 293.66, endFreq: 1174.6, durationSec: 1.05, waveform: 'triangle', gain: 0.32, attackSec: 0.04, releaseSec: 0.12, detuneCents: 6 });
        synthWingFlutter(c, { startSec: 0.1, durationSec: 0.9, gain: 0.22, rateHz: 14, bright: true, seed: 104 });
        return trimAndNormalizeClip(c, 0.86);
    })());

    bank.set('combat_ko', (() => {
        const c = createStereoBuffer(0.95);
        const destroy = assets.get('sfx_candle_destroy.wav');
        if (destroy) mixClip(c, destroy, 0.8, 0);
        synthSweepTone(c, { startSec: 0, startFreq: 110, endFreq: 30, durationSec: 0.65, waveform: 'triangle', gain: 0.85, attackSec: 0.002 });
        synthSweepTone(c, { startSec: 0.02, startFreq: 311, endFreq: 78, durationSec: 0.45, waveform: 'saw', gain: 0.26, attackSec: 0.002 });
        return trimAndNormalizeClip(c, 0.92);
    })());

    bank.set('combat_victory', (() => {
        const c = createStereoBuffer(1.80);
        const bigWin = assets.get('sfx_big_win.wav');
        if (bigWin) mixClip(c, bigWin, 0.82, 0);
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            synthSweepTone(c, { startSec: idx * 0.10, startFreq: f, endFreq: f, durationSec: 0.55 - idx * 0.04, waveform: 'triangle', gain: 0.36, attackSec: 0.01 });
        });
        synthSweepTone(c, { startSec: 0.42, startFreq: 1046.5, endFreq: 1046.5, durationSec: 1.15, waveform: 'sine', gain: 0.38, attackSec: 0.02 });
        synthSweepTone(c, { startSec: 0.42, startFreq: 1318.5, endFreq: 1318.5, durationSec: 1.15, waveform: 'sine', gain: 0.28, attackSec: 0.02 });
        return trimAndNormalizeClip(c, 0.90);
    })());

    // Angel cues (celestial, crisp wing flutter & coins)
    bank.set('angel_enter', (() => {
        const c = createStereoBuffer(0.42);
        synthWingFlutter(c, { durationSec: 0.38, gain: 0.38, rateHz: 18, bright: true, seed: 201 });
        synthSweepTone(c, { startSec: 0.02, startFreq: 523.25, endFreq: 783.99, durationSec: 0.30, waveform: 'sine', gain: 0.40, attackSec: 0.02 });
        synthSweepTone(c, { startSec: 0.08, startFreq: 783.99, endFreq: 1046.5, durationSec: 0.28, waveform: 'triangle', gain: 0.30, attackSec: 0.02 });
        return trimAndNormalizeClip(c, 0.80);
    })());

    bank.set('angel_approach', (() => {
        const c = createStereoBuffer(0.28);
        synthSweepTone(c, { startSec: 0.0, startFreq: 659.25, endFreq: 987.77, durationSec: 0.22, waveform: 'sine', gain: 0.42, attackSec: 0.015 });
        synthWingFlutter(c, { durationSec: 0.22, gain: 0.22, rateHz: 20, bright: true, seed: 202 });
        return trimAndNormalizeClip(c, 0.74);
    })());

    bank.set('angel_grab', (() => {
        const c = createStereoBuffer(0.32);
        synthSweepTone(c, { startSec: 0.0, startFreq: 240, endFreq: 420, durationSec: 0.09, waveform: 'triangle', gain: 0.45, attackSec: 0.004 });
        synthSweepTone(c, { startSec: 0.05, startFreq: 783.99, endFreq: 1174.66, durationSec: 0.22, waveform: 'sine', gain: 0.55, attackSec: 0.006 });
        return trimAndNormalizeClip(c, 0.85);
    })());

    bank.set('angel_coin_reward', (() => {
        const c = createStereoBuffer(0.38);
        const buy = assets.get('sfx_buy_green.wav');
        if (buy) mixClip(c, buy, 0.45, 0);
        synthSweepTone(c, { startSec: 0.0, startFreq: 987.77, endFreq: 987.77, durationSec: 0.11, waveform: 'sine', gain: 0.55, attackSec: 0.003 });
        synthSweepTone(c, { startSec: 0.075, startFreq: 1318.51, endFreq: 1318.51, durationSec: 0.24, waveform: 'sine', gain: 0.62, attackSec: 0.003 });
        return trimAndNormalizeClip(c, 0.86);
    })());

    bank.set('angel_ascend', (() => {
        const c = createStereoBuffer(0.45);
        synthWingFlutter(c, { durationSec: 0.40, gain: 0.34, rateHz: 16, bright: true, seed: 205 });
        synthSweepTone(c, { startSec: 0.0, startFreq: 659.25, endFreq: 1567.98, durationSec: 0.38, waveform: 'sine', gain: 0.38, attackSec: 0.02 });
        return trimAndNormalizeClip(c, 0.76);
    })());

    // Demon cues (dark sub-synth, gritty rumble & shadow sweeps)
    bank.set('demon_emerge', (() => {
        const c = createStereoBuffer(0.55);
        synthSweepTone(c, { startSec: 0.0, startFreq: 110, endFreq: 55, durationSec: 0.48, waveform: 'saw', gain: 0.42, attackSec: 0.025 });
        synthSweepTone(c, { startSec: 0.0, startFreq: 155.56, endFreq: 77.78, durationSec: 0.45, waveform: 'triangle', gain: 0.48, attackSec: 0.025 });
        synthWingFlutter(c, { durationSec: 0.46, gain: 0.30, rateHz: 7, bright: false, seed: 301 });
        return trimAndNormalizeClip(c, 0.84);
    })());

    bank.set('demon_approach', (() => {
        const c = createStereoBuffer(0.26);
        synthSweepTone(c, { startSec: 0.0, startFreq: 146.83, endFreq: 130.81, durationSec: 0.14, waveform: 'saw', gain: 0.36, attackSec: 0.008 });
        synthSweepTone(c, { startSec: 0.09, startFreq: 138.59, endFreq: 110.0, durationSec: 0.15, waveform: 'triangle', gain: 0.44, attackSec: 0.008 });
        return trimAndNormalizeClip(c, 0.76);
    })());

    bank.set('demon_grab', (() => {
        const c = createStereoBuffer(0.30);
        const sell = assets.get('sfx_sell_red.wav');
        if (sell) mixClip(c, sell, 0.55, 0);
        synthSweepTone(c, { startSec: 0.0, startFreq: 165, endFreq: 58, durationSec: 0.22, waveform: 'triangle', gain: 0.60, attackSec: 0.003 });
        return trimAndNormalizeClip(c, 0.84);
    })());

    bank.set('demon_carry', (() => {
        const c = createStereoBuffer(0.36);
        synthSweepTone(c, { startSec: 0.0, startFreq: 98, endFreq: 78, durationSec: 0.28, waveform: 'saw', gain: 0.34, attackSec: 0.02 });
        synthWingFlutter(c, { durationSec: 0.30, gain: 0.22, rateHz: 9, bright: false, seed: 304 });
        return trimAndNormalizeClip(c, 0.76);
    })());

    bank.set('demon_vanish', (() => {
        const c = createStereoBuffer(0.48);
        synthSweepTone(c, { startSec: 0.0, startFreq: 260, endFreq: 48, durationSec: 0.42, waveform: 'triangle', gain: 0.48, attackSec: 0.01 });
        synthWingFlutter(c, { durationSec: 0.42, gain: 0.28, rateHz: 5, bright: false, seed: 305 });
        return trimAndNormalizeClip(c, 0.80);
    })());

    // Money Flow cues
    bank.set('money_flow_positive', assetOrSynth('sfx_buy_green.wav', () => {
        const c = createStereoBuffer(0.22);
        synthSweepTone(c, { startSec: 0.0, startFreq: 880, endFreq: 1174.66, durationSec: 0.18, waveform: 'sine', gain: 0.55, attackSec: 0.005 });
        return c;
    }));

    bank.set('money_flow_negative', assetOrSynth('sfx_sell_red.wav', () => {
        const c = createStereoBuffer(0.24);
        synthSweepTone(c, { startSec: 0.0, startFreq: 293.66, endFreq: 164.81, durationSec: 0.20, waveform: 'triangle', gain: 0.55, attackSec: 0.005 });
        return c;
    }));

    bank.set('money_flow_surge', (() => {
        const c = createStereoBuffer(0.45);
        const combo = assets.get('sfx_combo.wav');
        const buy = assets.get('sfx_buy_green.wav');
        if (buy) mixClip(c, buy, 0.50, 0);
        if (combo) mixClip(c, combo, 0.42, 0);
        synthSweepTone(c, { startSec: 0.0, startFreq: 523.25, endFreq: 1046.5, durationSec: 0.34, waveform: 'triangle', gain: 0.42, attackSec: 0.01 });
        synthSweepTone(c, { startSec: 0.08, startFreq: 783.99, endFreq: 1567.98, durationSec: 0.32, waveform: 'sine', gain: 0.34, attackSec: 0.01 });
        return trimAndNormalizeClip(c, 0.86);
    })());

    return bank;
}

/**
 * Deduplicates by ID, enforces temporal ordering, per-type cooldowns,
 * and layer/global polyphony limits so compressed 54x timeline bursts stay clear.
 */
export function deduplicateAndScheduleAudioEvents(rawEvents, options = {}) {
    const totalDurationSeconds = Number(options.totalDurationSeconds ?? 120);
    const maxVoicesPerLayer = Math.max(1, Number(options.maxVoicesPerLayer ?? 3));
    const maxTotalSfxVoices = Math.max(2, Number(options.maxTotalSfxVoices ?? 6));

    const seenIds = new Set();
    const valid = [];
    let duplicateIdsSuppressed = 0;

    for (const ev of Array.isArray(rawEvents) ? rawEvents : []) {
        if (!ev || typeof ev.id !== 'string' || !ev.id) continue;
        if (seenIds.has(ev.id)) {
            duplicateIdsSuppressed++;
            continue;
        }
        const t = Number(ev.videoTimeSeconds);
        if (!Number.isFinite(t) || t < 0 || t >= totalDurationSeconds - 0.1) continue;
        seenIds.add(ev.id);
        valid.push({
            id: ev.id,
            type: String(ev.type || 'money_flow_positive'),
            layer: ev.layer === 'combat' || ev.layer === 'money_flow' ? ev.layer : 'combat',
            videoTimeSeconds: t,
            durationSeconds: Math.max(0.08, Math.min(2.5, Number(ev.durationSeconds ?? 0.35))),
            volume: Math.max(0.05, Math.min(1.0, Number(ev.volume ?? 0.7))),
            priority: Number(ev.priority ?? 5),
            pan: Math.max(-1, Math.min(1, Number(ev.pan ?? 0))),
            visualEventId: ev.visualEventId ?? null,
        });
    }

    valid.sort((a, b) => {
        if (a.videoTimeSeconds !== b.videoTimeSeconds) return a.videoTimeSeconds - b.videoTimeSeconds;
        if (a.priority !== b.priority) return b.priority - a.priority;
        return a.id.localeCompare(b.id);
    });

    const lastByType = new Map();
    const activeIntervals = [];
    const scheduled = [];
    let cooldownThrottled = 0;
    let polyphonyDropped = 0;

    for (const ev of valid) {
        const minGap = DEFAULT_MIN_TYPE_GAP[ev.type] ?? 0;
        const prevT = lastByType.get(ev.type) ?? -Infinity;
        if (minGap > 0 && ev.videoTimeSeconds - prevT < minGap * 0.72) {
            cooldownThrottled++;
            continue;
        }

        const start = ev.videoTimeSeconds;
        const end = Math.min(totalDurationSeconds, start + Math.min(ev.durationSeconds, 0.75));
        for (let i = activeIntervals.length - 1; i >= 0; i--) {
            if (activeIntervals[i].end <= start) activeIntervals.splice(i, 1);
        }

        const layerCount = activeIntervals.filter((x) => x.layer === ev.layer).length;
        if (layerCount >= maxVoicesPerLayer || activeIntervals.length >= maxTotalSfxVoices) {
            const lowest = activeIntervals.reduce((acc, item) => (!acc || item.priority < acc.priority ? item : acc), null);
            if (!lowest || lowest.priority >= ev.priority) {
                polyphonyDropped++;
                continue;
            }
            const idx = activeIntervals.indexOf(lowest);
            if (idx >= 0) activeIntervals.splice(idx, 1);
        }

        const polyScale = activeIntervals.length >= 2 ? 1 / Math.sqrt(activeIntervals.length) : 1;
        lastByType.set(ev.type, ev.videoTimeSeconds);
        activeIntervals.push({ layer: ev.layer, priority: ev.priority, start, end });
        scheduled.push({ ...ev, gainScale: Number(polyScale.toFixed(4)) });
    }

    return {
        events: scheduled,
        stats: {
            inputCount: Array.isArray(rawEvents) ? rawEvents.length : 0,
            scheduledCount: scheduled.length,
            duplicateIdsSuppressed,
            cooldownThrottled,
            polyphonyDropped,
            byLayer: {
                combat: scheduled.filter((e) => e.layer === 'combat').length,
                money_flow: scheduled.filter((e) => e.layer === 'money_flow').length,
            },
            combatEvents: scheduled.filter((e) => e.type.startsWith('combat_')).length,
            angelEvents: scheduled.filter((e) => e.type.startsWith('angel_')).length,
            demonEvents: scheduled.filter((e) => e.type.startsWith('demon_')).length,
            moneyFlowEvents: scheduled.filter((e) => e.type.startsWith('money_flow_')).length,
            finaleEvents: scheduled.filter((e) => e.id.startsWith('finale:')).length,
        },
    };
}

function renderContinuousMusicBed(assets, totalDurationSeconds, roundWindowSeconds, volume = 0.44) {
    const bed = createStereoBuffer(totalDurationSeconds, AUDIO_SAMPLE_RATE);
    const loopClip = assets.get('music_arena_loop_132bpm.wav');
    const totalSamples = bed.left.length;

    if (loopClip && loopClip.left.length > AUDIO_SAMPLE_RATE) {
        const loopLen = loopClip.left.length;
        const xfSamples = Math.min(576, Math.floor(loopLen / 8));
        for (let i = 0; i < totalSamples; i++) {
            const pos = i % loopLen;
            let l = loopClip.left[pos];
            let r = loopClip.right[pos];
            if (pos < xfSamples && i >= loopLen) {
                const blend = pos / xfSamples;
                const tailPos = loopLen - xfSamples + pos;
                l = loopClip.left[tailPos] * (1 - blend) + l * blend;
                r = loopClip.right[tailPos] * (1 - blend) + r * blend;
            }
            bed.left[i] = l;
            bed.right[i] = r;
        }
    } else {
        // Fallback original 132 BPM arcade bass/arpeggio bed if WAV asset folder absent.
        const beatSec = 60 / 132;
        const notes = [110, 110, 130.81, 146.83, 164.81, 146.83, 130.81, 123.47];
        const steps = Math.ceil(totalDurationSeconds / (beatSec / 2));
        for (let step = 0; step < steps; step++) {
            const t = step * (beatSec / 2);
            if (t >= totalDurationSeconds - 0.5) break;
            const note = notes[step % notes.length];
            synthSweepTone(bed, {
                startSec: t,
                durationSec: beatSec * 0.42,
                startFreq: note,
                endFreq: note,
                waveform: 'triangle',
                gain: 0.24,
                attackSec: 0.008,
                releaseSec: 0.08,
            });
        }
    }

    // Add progressive energy during late battle + finale, with smooth 3.0s fade-out at end.
    const fadeStartSample = Math.max(0, Math.round((totalDurationSeconds - 3.0) * AUDIO_SAMPLE_RATE));
    const endSilentSample = Math.max(fadeStartSample + 1, Math.round((totalDurationSeconds - 0.12) * AUDIO_SAMPLE_RATE));
    for (let i = 0; i < totalSamples; i++) {
        const t = i / AUDIO_SAMPLE_RATE;
        const battleFrac = Math.min(1, t / Math.max(1, roundWindowSeconds));
        const inFinale = t >= roundWindowSeconds;
        let energy = inFinale ? 1.06 : 0.78 + battleFrac * 0.20;

        if (i >= fadeStartSample) {
            const frac = Math.min(1, (i - fadeStartSample) / Math.max(1, endSilentSample - fadeStartSample));
            energy *= Math.cos(frac * Math.PI * 0.5);
        }
        bed.left[i] *= volume * energy;
        bed.right[i] *= volume * energy;
    }

    return bed;
}

function writeStereoWav16(left, right, sampleRate = AUDIO_SAMPLE_RATE) {
    const frames = left.length;
    const dataBytes = frames * 4;
    const out = Buffer.allocUnsafe(44 + dataBytes);

    out.write('RIFF', 0, 'ascii');
    out.writeUInt32LE(36 + dataBytes, 4);
    out.write('WAVE', 8, 'ascii');
    out.write('fmt ', 12, 'ascii');
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20); // PCM
    out.writeUInt16LE(2, 22); // stereo
    out.writeUInt32LE(sampleRate, 24);
    out.writeUInt32LE(sampleRate * 4, 28);
    out.writeUInt16LE(4, 32);
    out.writeUInt16LE(16, 34);
    out.write('data', 36, 'ascii');
    out.writeUInt32LE(dataBytes, 40);

    let offset = 44;
    for (let i = 0; i < frames; i++) {
        const lSoft = Math.abs(left[i]) > 0.88 ? Math.tanh(left[i]) : left[i];
        const rSoft = Math.abs(right[i]) > 0.88 ? Math.tanh(right[i]) : right[i];
        const lInt = Math.max(-32767, Math.min(32767, Math.round(lSoft * 32767)));
        const rInt = Math.max(-32767, Math.min(32767, Math.round(rSoft * 32767)));
        out.writeInt16LE(lInt, offset);
        out.writeInt16LE(rInt, offset + 2);
        offset += 4;
    }
    return out;
}

export async function synthesizeRawArcadeTurboWav({
    events,
    outputWavPath,
    totalDurationSeconds = 120,
    roundWindowSeconds = 100,
    assetsDir = resolveAudioAssetsDir(),
    layerMix = {},
}) {
    const assets = await loadProjectAudioAssets(assetsDir);
    const bank = buildSoundBank(assets);
    const { events: scheduled, stats } = deduplicateAndScheduleAudioEvents(events, {
        totalDurationSeconds,
        maxVoicesPerLayer: 3,
        maxTotalSfxVoices: 6,
    });

    const musicGain = Number(layerMix.music ?? 0.46);
    const combatGain = Number(layerMix.combat ?? 0.86);
    const moneyFlowGain = Number(layerMix.moneyFlow ?? 0.74);

    const music = renderContinuousMusicBed(assets, totalDurationSeconds, roundWindowSeconds, musicGain);
    const sfx = createStereoBuffer(totalDurationSeconds, AUDIO_SAMPLE_RATE);

    // Sidechain duck envelope at 5ms blocks
    const blockSamples = Math.round(AUDIO_SAMPLE_RATE * 0.005);
    const blockCount = Math.ceil(music.left.length / blockSamples);
    const targetDuck = new Float32Array(blockCount).fill(1.0);

    for (const ev of scheduled) {
        const clip = bank.get(ev.type) ?? bank.get('money_flow_positive');
        if (!clip) continue;
        const startSample = Math.round(ev.videoTimeSeconds * AUDIO_SAMPLE_RATE);
        const layerGain = ev.layer === 'combat' ? combatGain : moneyFlowGain;
        const gain = ev.volume * ev.gainScale * layerGain;

        // Equal-power stereo pan in [-1, 1]
        const theta = ((ev.pan + 1) * 0.25) * Math.PI;
        const panL = Math.cos(theta) * Math.SQRT2 * 0.72;
        const panR = Math.sin(theta) * Math.SQRT2 * 0.72;

        const maxLen = Math.min(clip.left.length, sfx.left.length - startSample);
        for (let i = 0; i < maxLen; i++) {
            if (startSample + i < 0) continue;
            const monoSample = (clip.left[i] + clip.right[i]) * 0.5 * gain;
            sfx.left[startSample + i] += (clip.left[i] * 0.4 + monoSample * 0.6) * panL;
            sfx.right[startSample + i] += (clip.right[i] * 0.4 + monoSample * 0.6) * panR;
        }

        if (ev.priority >= 6) {
            const duckDepth = ev.priority >= 9 ? 0.56 : ev.priority >= 7 ? 0.68 : 0.80;
            const b0 = Math.max(0, Math.floor(startSample / blockSamples));
            const b1 = Math.min(blockCount - 1, Math.floor((startSample + Math.min(maxLen, AUDIO_SAMPLE_RATE * 0.45)) / blockSamples));
            for (let b = b0; b <= b1; b++) {
                if (duckDepth < targetDuck[b]) targetDuck[b] = duckDepth;
            }
        }
    }

    // Smooth ducking envelope (fast attack, gentle 220ms release)
    let env = 1.0;
    const attackCoef = 1 - Math.exp(-0.005 / 0.035);
    const releaseCoef = 1 - Math.exp(-0.005 / 0.22);
    for (let b = 0; b < blockCount; b++) {
        const target = targetDuck[b];
        const coef = target < env ? attackCoef : releaseCoef;
        env += (target - env) * coef;
        const s0 = b * blockSamples;
        const s1 = Math.min(music.left.length, s0 + blockSamples);
        for (let i = s0; i < s1; i++) {
            music.left[i] = music.left[i] * env + sfx.left[i];
            music.right[i] = music.right[i] * env + sfx.right[i];
        }
    }

    await fs.mkdir(path.dirname(outputWavPath), { recursive: true });
    await fs.writeFile(outputWavPath, writeStereoWav16(music.left, music.right, AUDIO_SAMPLE_RATE));
    return {
        outputWavPath,
        totalDurationSeconds,
        scheduledCount: scheduled.length,
        stats,
    };
}

function extractLastJsonBlock(text) {
    const start = text.lastIndexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) {
        throw new Error(`loudnorm_json_not_found: ${text.slice(-400)}`);
    }
    return JSON.parse(text.slice(start, end + 1));
}

export async function measureLoudnorm(mediaPath) {
    const { stderr } = await runProcess('ffmpeg', [
        '-hide_banner',
        '-nostats',
        '-i', mediaPath,
        '-af', `loudnorm=I=${TARGET_INTEGRATED_LUFS}:TP=${TARGET_TRUE_PEAK_DBTP}:LRA=${TARGET_LRA}:print_format=json`,
        '-f', 'null',
        '-',
    ]);
    return extractLastJsonBlock(stderr);
}

export async function masterAndNormalizeAudio({ rawWavPath, outputAudioPath }) {
    await fs.mkdir(path.dirname(outputAudioPath), { recursive: true });
    const measured = await measureLoudnorm(rawWavPath);

    const inputI = Number(measured.input_i);
    const inputTp = Number(measured.input_tp);
    const inputLra = Number(measured.input_lra);
    const inputThresh = Number(measured.input_thresh);
    const targetOffset = Number(measured.target_offset);

    const filter = Number.isFinite(inputI) && Number.isFinite(inputTp) && Number.isFinite(inputLra) && Number.isFinite(inputThresh) && Number.isFinite(targetOffset)
        ? `loudnorm=I=${TARGET_INTEGRATED_LUFS}:TP=${TARGET_TRUE_PEAK_DBTP}:LRA=${TARGET_LRA}:measured_i=${inputI}:measured_tp=${inputTp}:measured_lra=${inputLra}:measured_thresh=${inputThresh}:offset=${targetOffset}:linear=true:print_format=json`
        : `loudnorm=I=${TARGET_INTEGRATED_LUFS}:TP=${TARGET_TRUE_PEAK_DBTP}:LRA=${TARGET_LRA}:print_format=json`;

    const { stderr } = await runProcess('ffmpeg', [
        '-y',
        '-hide_banner',
        '-i', rawWavPath,
        '-af', filter,
        '-c:a', 'aac',
        '-ar', String(AUDIO_SAMPLE_RATE),
        '-ac', String(AUDIO_CHANNELS),
        '-b:a', '192k',
        '-movflags', '+faststart',
        outputAudioPath,
    ]);

    let masteredStats = null;
    try {
        masteredStats = extractLastJsonBlock(stderr);
    } catch {
        masteredStats = await measureLoudnorm(outputAudioPath);
    }
    return {
        outputAudioPath,
        pass1: measured,
        pass2: masteredStats,
    };
}

export async function renderArcadeTurboAudioTrack({
    events,
    workDir,
    outputAudioPath,
    totalDurationSeconds = 120,
    roundWindowSeconds = 100,
    assetsDir = resolveAudioAssetsDir(),
    layerMix = {},
}) {
    await fs.mkdir(workDir, { recursive: true });
    const rawWavPath = path.join(workDir, 'arcade-turbo-raw-mix.wav');
    const synth = await synthesizeRawArcadeTurboWav({
        events,
        outputWavPath: rawWavPath,
        totalDurationSeconds,
        roundWindowSeconds,
        assetsDir,
        layerMix,
    });
    const mastered = await masterAndNormalizeAudio({
        rawWavPath,
        outputAudioPath,
    });
    return {
        ...synth,
        ...mastered,
        rawWavPath,
    };
}

export async function muxArcadeTurboVideoWithAudio({ videoPath, audioPath, outputPath }) {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await runProcess('ffmpeg', [
        '-y',
        '-hide_banner',
        '-i', videoPath,
        '-i', audioPath,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'copy',
        '-shortest',
        '-movflags', '+faststart',
        outputPath,
    ]);
    return outputPath;
}

export async function detectAudioSilence(mediaPath, noiseDb = -45, minDurationSec = 2.0) {
    const { stderr } = await runProcess('ffmpeg', [
        '-hide_banner',
        '-nostats',
        '-i', mediaPath,
        '-af', `silencedetect=noise=${noiseDb}dB:d=${minDurationSec}`,
        '-f', 'null',
        '-',
    ]);
    const intervals = [];
    let currentStart = null;
    for (const line of stderr.split(/\r?\n/)) {
        const startMatch = line.match(/silence_start:\s*([0-9.+-]+)/);
        if (startMatch) {
            currentStart = Number(startMatch[1]);
        }
        const endMatch = line.match(/silence_end:\s*([0-9.+-]+)\s*\|\s*silence_duration:\s*([0-9.+-]+)/);
        if (endMatch) {
            const end = Number(endMatch[1]);
            const duration = Number(endMatch[2]);
            intervals.push({ start: currentStart ?? Math.max(0, end - duration), end, duration });
            currentStart = null;
        }
    }
    return intervals;
}

export async function probeMediaStreams(mediaPath) {
    const { stdout } = await runProcess('ffprobe', [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_streams',
        '-show_format',
        mediaPath,
    ]);
    return JSON.parse(stdout);
}

/**
 * Fail-closed validator for mastered Arcade Turbo MP4 video + audio.
 */
export async function validateArcadeTurboAudio({
    mp4Path,
    timelineAudit,
    expectedDurationSeconds = 120,
    requireCollectors = true,
}) {
    if (!existsSync(mp4Path)) {
        throw new Error(`audio_validation_missing_file:${mp4Path}`);
    }

    const probe = await probeMediaStreams(mp4Path);
    const streams = Array.isArray(probe.streams) ? probe.streams : [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    if (!videoStream) throw new Error('audio_validation_missing_video_stream');
    if (!audioStream) throw new Error('audio_validation_missing_audio_stream');

    if (String(audioStream.codec_name).toLowerCase() !== 'aac') {
        throw new Error(`audio_validation_unexpected_codec:${audioStream.codec_name}`);
    }
    if (Number(audioStream.sample_rate) !== AUDIO_SAMPLE_RATE) {
        throw new Error(`audio_validation_unexpected_sample_rate:${audioStream.sample_rate}`);
    }
    if (Number(audioStream.channels) !== AUDIO_CHANNELS) {
        throw new Error(`audio_validation_unexpected_channels:${audioStream.channels}`);
    }
    const bitrate = Number(audioStream.bit_rate ?? 0);
    if (bitrate > 0 && bitrate < 128000) {
        throw new Error(`audio_validation_low_bitrate:${bitrate}`);
    }

    const videoDuration = Number(videoStream.duration ?? probe.format?.duration ?? 0);
    const audioDuration = Number(audioStream.duration ?? probe.format?.duration ?? 0);
    if (Math.abs(videoDuration - audioDuration) > 0.35) {
        throw new Error(`audio_validation_av_drift:video=${videoDuration},audio=${audioDuration}`);
    }
    if (Math.abs(audioDuration - expectedDurationSeconds) > 1.25) {
        throw new Error(`audio_validation_duration_mismatch:actual=${audioDuration},expected=${expectedDurationSeconds}`);
    }

    const silenceIntervals = await detectAudioSilence(mp4Path, -45, 2.0);
    const middleSilence = silenceIntervals.filter((gap) => gap.start >= 1.0 && gap.end <= expectedDurationSeconds - 4.0);
    if (middleSilence.length > 0) {
        throw new Error(`audio_validation_unintended_silence:${JSON.stringify(middleSilence)}`);
    }

    const loud = await measureLoudnorm(mp4Path);
    const integratedLufs = Number(loud.input_i);
    const truePeakDbtp = Number(loud.input_tp);
    const lra = Number(loud.input_lra);
    if (!Number.isFinite(integratedLufs) || integratedLufs < -19.0 || integratedLufs > -13.0) {
        throw new Error(`audio_validation_loudness_out_of_range:${integratedLufs}`);
    }
    if (!Number.isFinite(truePeakDbtp) || truePeakDbtp > -0.5) {
        throw new Error(`audio_validation_true_peak_too_high:${truePeakDbtp}`);
    }

    if (timelineAudit) {
        if (Number(timelineAudit.combatEvents ?? 0) <= 0) {
            throw new Error('audio_validation_missing_combat_events');
        }
        if (Number(timelineAudit.finaleEvents ?? 0) <= 0) {
            throw new Error('audio_validation_missing_finale_events');
        }
        if (requireCollectors) {
            if (Number(timelineAudit.moneyFlowEvents ?? 0) <= 0) {
                throw new Error('audio_validation_missing_money_flow_events');
            }
            if (Number(timelineAudit.angelEvents ?? 0) <= 0) {
                throw new Error('audio_validation_missing_angel_events');
            }
            if (Number(timelineAudit.demonEvents ?? 0) <= 0) {
                throw new Error('audio_validation_missing_demon_events');
            }
        }
    }

    return {
        valid: true,
        codec: audioStream.codec_name,
        sampleRate: Number(audioStream.sample_rate),
        channels: Number(audioStream.channels),
        bitRate: bitrate,
        videoDuration,
        audioDuration,
        avDriftSeconds: Number(Math.abs(videoDuration - audioDuration).toFixed(4)),
        integratedLufs,
        truePeakDbtp,
        lra,
        silenceIntervals,
    };
}
