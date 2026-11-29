#!/usr/bin/env node
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    VIDEO_FORMAT,
    buildArcadeTurboPlan,
    normalizeCulture,
    unpackArcadeTurboFrameBundle,
} from './arcade-turbo-planner.mjs';
import {
    AUDIO_SAMPLE_RATE,
    muxArcadeTurboVideoWithAudio,
    probeMediaStreams,
    renderArcadeTurboAudioTrack,
    validateArcadeTurboAudio,
} from './arcade-turbo-audio-engine.mjs';
import { arcadeTurboBrowserlessFunction } from './arcade-turbo-browserless-function.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function loadOptionalMediaHelpers() {
    const candidates = [
        path.resolve(__dirname, './capture-media.mjs'),
        path.resolve(__dirname, '../arena-pressure/capture-media.mjs'),
    ];
    for (const candidate of candidates) {
        if (!existsSync(candidate)) continue;
        try {
            return await import(pathToFileURL(candidate).href);
        } catch {
            // Fall through to self-contained helpers
        }
    }
    return null;
}

function redactSecret(text, secrets = []) {
    let out = String(text ?? '');
    for (const secret of secrets) {
        if (!secret || secret.length < 4) continue;
        out = out.split(secret).join('***REDACTED***');
    }
    return out;
}

function runProcess(command, args, timeoutMs = 180000) {
    return new Promise((resolve, reject) => {
        execFile(command, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error(`${command} failed: ${stderr?.trim() || stdout?.trim() || error.message}`));
                return;
            }
            resolve({ stdout: stdout ?? '', stderr: stderr ?? '' });
        });
    });
}

function parseArgs(argv) {
    const opts = {
        matchId: 0,
        culture: process.env.CANDLE_BATTLE_CULTURE ?? 'pt',
        outputDir: process.env.BROWSERLESS_CAPTURE_ROOT ?? path.resolve(process.cwd(), 'tmp/arcade-turbo-capture'),
        webBaseUrl: process.env.CRIPTOVERSUS_WEB_BASE_URL ?? 'http://127.0.0.1:5000',
        apiBaseUrl: process.env.CRIPTOVERSUS_API_BASE_URL ?? 'http://127.0.0.1:5001',
        browserlessUrl: process.env.BROWSERLESS_URL ?? 'http://127.0.0.1:3000',
        captureKey: process.env.ARENA_PRESSURE_CAPTURE_KEY ?? '',
        apiToken: process.env.SOCIAL_AUTOMATION_TOKEN ?? '',
        allowSynthetic: false,
        resume: true,
        requireCollectors: true,
        lockPath: process.env.BROWSERLESS_LOCK_PATH ?? '',
        lockStaleMs: Number(process.env.BROWSERLESS_LOCK_STALE_MS ?? 45 * 60 * 1000),
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const next = () => argv[++i];
        if (arg === '--match-id') opts.matchId = Number(next());
        else if (arg === '--culture') opts.culture = next();
        else if (arg === '--output') opts.outputDir = next();
        else if (arg === '--web-base-url') opts.webBaseUrl = next();
        else if (arg === '--api-base-url') opts.apiBaseUrl = next();
        else if (arg === '--browserless-url') opts.browserlessUrl = next();
        else if (arg === '--capture-key') opts.captureKey = next();
        else if (arg === '--api-token') opts.apiToken = next();
        else if (arg === '--lock-path') opts.lockPath = next();
        else if (arg === '--allow-synthetic') opts.allowSynthetic = true;
        else if (arg === '--no-resume') opts.resume = false;
        else if (arg === '--no-require-collectors') opts.requireCollectors = false;
    }

    if (!Number.isInteger(opts.matchId) || opts.matchId <= 0) {
        throw new Error('Missing or invalid --match-id');
    }
    opts.culture = normalizeCulture(opts.culture);
    if (!opts.lockPath) {
        opts.lockPath = path.join(opts.outputDir, 'browserless-preview.lock');
    }
    return opts;
}

async function fetchJson(url, token = '') {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return res.json();
}

async function acquireLock(lockPath, lockStaleMs) {
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    if (existsSync(lockPath)) {
        try {
            const stat = await fs.stat(lockPath);
            if (Date.now() - stat.mtimeMs > lockStaleMs) {
                await fs.unlink(lockPath);
            }
        } catch {
            // ignore race
        }
    }
    const handle = await fs.open(lockPath, 'wx');
    await handle.writeFile(JSON.stringify({ pid: process.pid, startedAtUtc: new Date().toISOString(), format: VIDEO_FORMAT }) + '\n');
    await handle.close();
}

async function releaseLock(lockPath) {
    try {
        await fs.unlink(lockPath);
    } catch {
        // already released
    }
}

export async function encodeFramesToMp4Segment({ frames, frameDir, segmentMp4Path, captureFps, outputFps, imageFormat = 'png' }) {
    await fs.mkdir(frameDir, { recursive: true });
    await fs.mkdir(path.dirname(segmentMp4Path), { recursive: true });

    const ext = imageFormat === 'jpeg' || imageFormat === 'jpg' ? 'jpg' : 'png';
    for (let i = 0; i < frames.length; i++) {
        const name = `frame-${String(i).padStart(5, '0')}.${ext}`;
        await fs.writeFile(path.join(frameDir, name), frames[i]);
    }

    const rangeFilter = ext === 'jpg' ? 'scale=in_range=full:out_range=limited,' : 'scale=out_range=limited,';
    await runProcess('ffmpeg', [
        '-y',
        '-hide_banner',
        '-framerate', String(captureFps),
        '-i', path.join(frameDir, `frame-%05d.${ext}`),
        '-vf', `fps=${outputFps},${rangeFilter}format=yuv420p`,
        '-c:v', 'libx264',
        '-preset', 'medium',
        '-crf', '19',
        '-pix_fmt', 'yuv420p',
        '-color_range', 'tv',
        '-an',
        '-movflags', '+faststart',
        segmentMp4Path,
    ]);

    return segmentMp4Path;
}

export async function concatenateSilentSegments({ segmentPaths, listPath, outputVideoPath }) {
    await fs.mkdir(path.dirname(outputVideoPath), { recursive: true });
    const lines = segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n';
    await fs.writeFile(listPath, lines, 'utf8');
    await runProcess('ffmpeg', [
        '-y',
        '-hide_banner',
        '-f', 'concat',
        '-safe', '0',
        '-i', listPath,
        '-c:v', 'copy',
        '-an',
        '-movflags', '+faststart',
        outputVideoPath,
    ]);
    return outputVideoPath;
}

export async function validateVideoStream({ mp4Path, expectedFrames = 3600, expectedWidth = 1280, expectedHeight = 720 }) {
    const probe = await probeMediaStreams(mp4Path);
    const v = (probe.streams ?? []).find((s) => s.codec_type === 'video');
    if (!v) throw new Error('video_validation_missing_stream');
    if (v.codec_name !== 'h264') throw new Error(`video_validation_bad_codec:${v.codec_name}`);
    if (Number(v.width) !== expectedWidth || Number(v.height) !== expectedHeight) {
        throw new Error(`video_validation_bad_dimensions:${v.width}x${v.height}`);
    }
    if (v.pix_fmt !== 'yuv420p') {
        throw new Error(`video_validation_bad_pix_fmt:${v.pix_fmt}`);
    }
    const nbFrames = Number(v.nb_frames ?? 0);
    if (expectedFrames > 0 && nbFrames > 0 && Math.abs(nbFrames - expectedFrames) > 4) {
        throw new Error(`video_validation_frame_count_mismatch:${nbFrames}_expected_${expectedFrames}`);
    }
    await runProcess('ffmpeg', ['-v', 'error', '-xerror', '-i', mp4Path, '-f', 'null', '-']);
    return {
        codec: v.codec_name,
        width: Number(v.width),
        height: Number(v.height),
        pixFmt: v.pix_fmt,
        nbFrames,
        duration: Number(v.duration ?? probe.format?.duration ?? 0),
    };
}

export function validateCollectorCompletion({ moneyFlowMetrics, allowSynthetic = false, requireCollectors = true }) {
    const coverage = moneyFlowMetrics?.moneyFlowCoverage;
    if (!coverage || coverage.available !== true) {
        throw new Error(`collector_validation_money_flow_unavailable:${coverage?.unavailableReason ?? 'missing'}`);
    }
    if (coverage.isSyntheticFixture === true && !allowSynthetic) {
        throw new Error('collector_validation_synthetic_fixture_rejected');
    }
    if (!requireCollectors) {
        return { valid: true };
    }
    const bags = Number(moneyFlowMetrics.positiveBagsEmitted ?? 0) + Number(moneyFlowMetrics.negativeBagsEmitted ?? 0);
    if (bags <= 0) throw new Error('collector_validation_no_money_bags_emitted');
    if (Number(moneyFlowMetrics.angelCyclesCompleted ?? 0) <= 0) {
        throw new Error('collector_validation_no_completed_angel_cycles');
    }
    if (Number(moneyFlowMetrics.demonCyclesCompleted ?? 0) <= 0) {
        throw new Error('collector_validation_no_completed_demon_cycles');
    }
    return { valid: true };
}

async function captureSegmentViaBrowserless({ browserlessUrl, code, context }) {
    const endpoint = `${browserlessUrl.replace(/\/$/, '')}/function`;
    const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, context }),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Browserless /function HTTP ${res.status}: ${text.slice(0, 400)}`);
    }
    const ab = await res.arrayBuffer();
    return unpackArcadeTurboFrameBundle(Buffer.from(ab));
}

async function writeJsonAtomic(filePath, data) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp.${process.pid}`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    await fs.rename(tmpPath, filePath);
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const mediaHelpers = await loadOptionalMediaHelpers();
    const safeRedact = mediaHelpers?.redactSecret
        ? (txt) => mediaHelpers.redactSecret(txt, [opts.captureKey, opts.apiToken])
        : (txt) => redactSecret(txt, [opts.captureKey, opts.apiToken]);

    const feedUrl = `${opts.apiBaseUrl.replace(/\/$/, '')}/api/matches/${opts.matchId}/candle-battles?take=200`;
    const mfUrl = `${opts.apiBaseUrl.replace(/\/$/, '')}/api/matches/${opts.matchId}/candle-battles/money-flow?bucketMs=1000&take=5000`;
    const [feed, mfHistory] = await Promise.all([
        fetchJson(feedUrl, opts.apiToken),
        fetchJson(mfUrl, opts.apiToken),
    ]);

    const plan = buildArcadeTurboPlan({
        matchId: opts.matchId,
        culture: opts.culture,
        isFinished: Boolean(feed.finished && feed.status === 'finished'),
        historyPoints: Array.isArray(feed.rounds) ? feed.rounds.length : 0,
        expectedRounds: feed.expectedRounds ?? feed.rounds?.length,
        moneyFlowCoverage: mfHistory.coverage,
        allowSyntheticFixture: opts.allowSynthetic,
    });

    const jobDir = path.join(opts.outputDir, `arcade-turbo-match-${opts.matchId}`);
    const manifestPath = path.join(jobDir, 'manifest.json');
    const finalMp4Path = path.join(opts.outputDir, `candle-battle-arcade-turbo-${opts.matchId}-${opts.culture}.mp4`);
    const reportPath = path.join(opts.outputDir, `candle-battle-arcade-turbo-${opts.matchId}-${opts.culture}.report.json`);
    const targetUrl = `${opts.webBaseUrl.replace(/\/$/, '')}/${opts.culture}/tv/candle-battle/${opts.matchId}/match?mode=arcadeTurboCapture`;

    await fs.mkdir(jobDir, { recursive: true });
    let manifest = {
        matchId: opts.matchId,
        videoFormat: VIDEO_FORMAT,
        culture: opts.culture,
        completedSegments: {},
        audioEventsById: {},
        latestMoneyFlowMetrics: null,
        latestAudioAudit: null,
    };

    if (opts.resume && existsSync(manifestPath)) {
        try {
            manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
        } catch {
            // start clean if manifest corrupt
        }
    }

    await acquireLock(opts.lockPath, opts.lockStaleMs);
    try {
        const browserlessCode = arcadeTurboBrowserlessFunction;
        const navUrl = new URL(targetUrl);
        const authorizedNavigation = {
            href: navUrl.href,
            protocol: navUrl.protocol,
            hostname: navUrl.hostname,
            port: navUrl.port,
            pathname: navUrl.pathname,
            search: navUrl.search,
        };

        for (const segment of plan.segments) {
            const existing = manifest.completedSegments[String(segment.index)];
            if (existing && existsSync(existing.segmentMp4Path)) {
                continue;
            }

            const bundle = await captureSegmentViaBrowserless({
                browserlessUrl: opts.browserlessUrl,
                code: browserlessCode,
                context: {
                    matchId: opts.matchId,
                    width: plan.width,
                    height: plan.height,
                    targetUrl,
                    authorizedNavigation,
                    captureKey: opts.captureKey,
                    segment,
                    allowSyntheticFixture: opts.allowSynthetic,
                },
            });

            const segFrameDir = path.join(jobDir, `seg-${String(segment.index).padStart(2, '0')}-frames`);
            const segMp4Path = path.join(jobDir, `seg-${String(segment.index).padStart(2, '0')}.mp4`);
            await encodeFramesToMp4Segment({
                frames: bundle.frames,
                frameDir: segFrameDir,
                segmentMp4Path: segMp4Path,
                captureFps: plan.captureFps,
                outputFps: plan.outputFps,
                imageFormat: bundle.metadata?.imageFormat ?? 'jpeg',
            });
            await fs.rm(segFrameDir, { recursive: true, force: true });

            for (const ev of bundle.metadata?.audioTimeline?.events ?? []) {
                if (ev?.id && !manifest.audioEventsById[ev.id]) {
                    manifest.audioEventsById[ev.id] = ev;
                }
            }
            if (bundle.metadata?.moneyFlowMetrics) {
                manifest.latestMoneyFlowMetrics = bundle.metadata.moneyFlowMetrics;
            }
            if (bundle.metadata?.fullAudioAudit) {
                manifest.latestAudioAudit = bundle.metadata.fullAudioAudit;
            }

            manifest.completedSegments[String(segment.index)] = {
                segmentMp4Path: segMp4Path,
                frames: bundle.frames.length,
            };
            await writeJsonAtomic(manifestPath, manifest);
        }

        const segmentPaths = plan.segments.map((s) => manifest.completedSegments[String(s.index)].segmentMp4Path);
        const silentVideoPath = path.join(jobDir, 'video-silent.mp4');
        await concatenateSilentSegments({
            segmentPaths,
            listPath: path.join(jobDir, 'segments.txt'),
            outputVideoPath: silentVideoPath,
        });

        const mergedAudioEvents = Object.values(manifest.audioEventsById);
        const audioOutPath = path.join(jobDir, 'audio-master.m4a');
        const audioRender = await renderArcadeTurboAudioTrack({
            events: mergedAudioEvents,
            workDir: path.join(jobDir, 'audio-work'),
            outputAudioPath: audioOutPath,
            totalDurationSeconds: plan.totalDurationSeconds,
            roundWindowSeconds: plan.roundWindowSeconds,
        });

        await muxArcadeTurboVideoWithAudio({
            videoPath: silentVideoPath,
            audioPath: audioOutPath,
            outputPath: finalMp4Path,
        });

        const videoCheck = await validateVideoStream({
            mp4Path: finalMp4Path,
            expectedFrames: plan.expectedOutputFrames,
            expectedWidth: plan.width,
            expectedHeight: plan.height,
        });
        const collectorCheck = validateCollectorCompletion({
            moneyFlowMetrics: manifest.latestMoneyFlowMetrics,
            allowSynthetic: opts.allowSynthetic,
            requireCollectors: opts.requireCollectors,
        });
        const audioAuditForCheck = manifest.latestAudioAudit ?? audioRender.stats;
        const audioCheck = await validateArcadeTurboAudio({
            mp4Path: finalMp4Path,
            timelineAudit: audioAuditForCheck,
            expectedDurationSeconds: plan.totalDurationSeconds,
            requireCollectors: opts.requireCollectors,
        });

        const report = {
            videoFormat: VIDEO_FORMAT,
            matchId: opts.matchId,
            culture: opts.culture,
            mp4Path: finalMp4Path,
            capturedAtUtc: new Date().toISOString(),
            plan,
            videoCheck,
            audioCheck,
            collectorCheck,
            moneyFlowMetrics: manifest.latestMoneyFlowMetrics,
            audioAudit: audioAuditForCheck,
            audioSchedulerStats: audioRender.stats,
        };
        await writeJsonAtomic(reportPath, report);

        console.log(`CV_FORMAT=${VIDEO_FORMAT}`);
        console.log(`CV_STATUS=captured`);
        console.log(`CV_MATCH_ID=${opts.matchId}`);
        console.log(`CV_MP4_PATH=${finalMp4Path}`);
        console.log(`CV_VIDEO_PATH=${finalMp4Path}`);
        console.log(`CV_REPORT_PATH=${reportPath}`);
        console.log(`CV_FRAMES=${videoCheck.nbFrames || plan.expectedOutputFrames}`);
        console.log(`CV_AUDIO_VALID=${audioCheck.valid ? 1 : 0}`);
        console.log(`CV_AUDIO_LUFS=${audioCheck.integratedLufs}`);
        console.log(`CV_AUDIO_TRUE_PEAK=${audioCheck.truePeakDbtp}`);
        console.log(`CV_COLLECTORS_VALID=${collectorCheck.valid ? 1 : 0}`);
        console.log(`CV_ANGELS_COMPLETED=${manifest.latestMoneyFlowMetrics?.angelCyclesCompleted ?? 0}`);
        console.log(`CV_DEMONS_COMPLETED=${manifest.latestMoneyFlowMetrics?.demonCyclesCompleted ?? 0}`);
        console.log(`CV_PUBLISH_READY=1`);
    } catch (error) {
        console.error(safeRedact(error?.stack || error?.message || String(error)));
        console.log(`CV_FORMAT=${VIDEO_FORMAT}`);
        console.log(`CV_STATUS=capture_failed`);
        console.log(`CV_AUDIO_VALID=0`);
        console.log(`CV_COLLECTORS_VALID=0`);
        console.log(`CV_PUBLISH_READY=0`);
        process.exitCode = 1;
    } finally {
        await releaseLock(opts.lockPath);
    }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isEntrypoint) {
    main();
}
