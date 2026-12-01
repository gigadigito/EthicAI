#!/usr/bin/env node
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    VIDEO_FORMAT,
    buildArcadeTurboPlan,
    evaluateHistoricalCoverage,
    evaluateOfficialMatchConsistency,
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

export function validateCollectorCompletion({
    moneyFlowMetrics,
    allowSynthetic = false,
    requireCollectors = true,
    strictThirds = false,
}) {
    const coverage = moneyFlowMetrics?.moneyFlowCoverage;
    if (!coverage || coverage.available !== true) {
        throw new Error(`collector_validation_money_flow_unavailable:${coverage?.unavailableReason ?? 'missing'}`);
    }
    if (coverage.isSyntheticFixture === true && !allowSynthetic) {
        throw new Error('collector_validation_synthetic_fixture_rejected');
    }
    if (!requireCollectors) {
        return { valid: true, coveredBattleThirds: Number(moneyFlowMetrics?.coveredBattleThirds ?? 0) };
    }
    const bags = Number(moneyFlowMetrics.positiveBagsEmitted ?? 0) + Number(moneyFlowMetrics.negativeBagsEmitted ?? 0);
    if (bags <= 0) throw new Error('collector_validation_no_money_bags_emitted');
    if (Number(moneyFlowMetrics.angelCyclesCompleted ?? 0) <= 0) {
        throw new Error('collector_validation_no_completed_angel_cycles');
    }
    if (Number(moneyFlowMetrics.demonCyclesCompleted ?? 0) <= 0) {
        throw new Error('collector_validation_no_completed_demon_cycles');
    }
    const coveredBattleThirds = moneyFlowMetrics.coveredBattleThirds != null
        ? Number(moneyFlowMetrics.coveredBattleThirds)
        : null;
    if ((strictThirds && (coveredBattleThirds ?? 0) < 3) || (coveredBattleThirds != null && coveredBattleThirds < 3)) {
        throw new Error(`collector_validation_incomplete_battle_thirds:${coveredBattleThirds ?? 0}_of_3`);
    }
    return { valid: true, coveredBattleThirds };
}

export function evaluatePublicationGates({
    captureValid,
    audioValid,
    collectorsValid,
    historicalCoverageCheck,
    officialMatchCheck,
    isSyntheticFixture = false,
}) {
    const capture = Boolean(captureValid);
    const audio = Boolean(audioValid);
    const collectors = Boolean(collectorsValid);
    const historicalCoverage = Boolean(historicalCoverageCheck?.valid);
    const officialMatch = Boolean(officialMatchCheck?.valid);
    const synthetic = Boolean(isSyntheticFixture);
    const publishReady = capture && audio && collectors && historicalCoverage && officialMatch && !synthetic;

    const failedGates = [];
    if (!capture) failedGates.push('capture');
    if (!audio) failedGates.push('audio');
    if (!collectors) failedGates.push('collectors');
    if (!historicalCoverage) failedGates.push('historical_coverage');
    if (!officialMatch) failedGates.push('official_match');
    if (synthetic) failedGates.push('synthetic_fixture');

    return {
        captureValid: capture,
        audioValid: audio,
        collectorsValid: collectors,
        historicalCoverageValid: historicalCoverage,
        officialMatchValid: officialMatch,
        isSyntheticFixture: synthetic,
        publishReady,
        failedGates,
    };
}

async function fetchAllMoneyFlowHistory(apiBaseUrl, matchId, token = '', bucketMs = 1000) {
    const base = apiBaseUrl.replace(/\/$/, '');
    const buildUrl = (afterMs = null, afterId = null) => {
        let url = `${base}/api/matches/${matchId}/candle-battles/money-flow?bucketMs=${bucketMs}&take=5000`;
        if (afterMs != null) url += `&afterEventTimeMs=${afterMs}`;
        if (afterId != null) url += `&afterId=${afterId}`;
        return url;
    };

    const first = await fetchJson(buildUrl(), token);
    if (!first || !first.hasMore) return first;

    const merged = Array.isArray(first.batches) ? [...first.batches] : [];
    const seenIds = new Set(merged.map((b) => `${b.side}:${b.sourceId}:${b.sequence}:${b.id}`));
    let afterMs = first.nextAfterEventTimeMs;
    let afterId = first.nextAfterId;
    let hasMore = Boolean(first.hasMore);

    for (let pageIndex = 1; hasMore && pageIndex < 24; pageIndex++) {
        if (afterMs == null) break;
        const page = await fetchJson(buildUrl(afterMs, afterId), token);
        const rows = Array.isArray(page?.batches) ? page.batches : [];
        if (rows.length === 0) break;
        for (const item of rows) {
            const key = `${item.side}:${item.sourceId}:${item.sequence}:${item.id}`;
            if (!seenIds.has(key)) {
                seenIds.add(key);
                merged.push(item);
            }
        }
        if (page.nextAfterEventTimeMs === afterMs && page.nextAfterId === afterId) break;
        afterMs = page.nextAfterEventTimeMs;
        afterId = page.nextAfterId;
        hasMore = Boolean(page.hasMore);
    }

    return {
        ...first,
        batches: merged,
        hasMore: false,
    };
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

    const apiBase = opts.apiBaseUrl.replace(/\/$/, '');
    const detailUrl = `${apiBase}/api/social/candle-battle-arcade-turbo/${opts.matchId}?language=${encodeURIComponent(opts.culture)}&includeRounds=true`;
    const [detail, mfHistory] = await Promise.all([
        fetchJson(detailUrl, opts.apiToken),
        fetchAllMoneyFlowHistory(apiBase, opts.matchId, opts.apiToken, 1000),
    ]);

    const coverage = mfHistory?.coverage ?? detail?.moneyFlowCoverage ?? null;
    const isSynthetic = coverage?.isSyntheticFixture === true;
    const officialRoundsCount = Array.isArray(detail?.rounds) ? detail.rounds.length : Number(detail?.confrontationCount ?? 0);
    const expectedConfrontations = Number(detail?.expectedConfrontations ?? officialRoundsCount);

    const plan = buildArcadeTurboPlan({
        matchId: opts.matchId,
        culture: opts.culture,
        isFinished: Boolean(
            detail?.isFinished === true
            || String(detail?.status ?? '').toLowerCase() === 'completed'
            || String(detail?.battleStatus ?? '').toLowerCase() === 'finished'
        ),
        historyPoints: officialRoundsCount,
        expectedRounds: expectedConfrontations,
        moneyFlowCoverage: coverage,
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
        latestFinalState: null,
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
            if (bundle.metadata?.final ?? bundle.metadata?.lastState) {
                manifest.latestFinalState = bundle.metadata.final ?? bundle.metadata.lastState;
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

        let videoCheck = null;
        let videoError = null;
        try {
            videoCheck = await validateVideoStream({
                mp4Path: finalMp4Path,
                expectedFrames: plan.expectedOutputFrames,
                expectedWidth: plan.width,
                expectedHeight: plan.height,
            });
        } catch (err) {
            videoError = err?.message || String(err);
        }

        let collectorCheck = { valid: false, reason: 'not_evaluated' };
        try {
            collectorCheck = validateCollectorCompletion({
                moneyFlowMetrics: manifest.latestMoneyFlowMetrics,
                allowSynthetic: opts.allowSynthetic,
                requireCollectors: opts.requireCollectors,
                strictThirds: opts.requireCollectors,
            });
        } catch (err) {
            collectorCheck = { valid: false, reason: err?.message || String(err) };
        }

        const audioAuditForCheck = manifest.latestAudioAudit ?? audioRender.stats;
        let audioCheck = { valid: false, reason: 'not_evaluated', integratedLufs: null, truePeakDbtp: null };
        try {
            audioCheck = await validateArcadeTurboAudio({
                mp4Path: finalMp4Path,
                timelineAudit: audioAuditForCheck,
                expectedDurationSeconds: plan.totalDurationSeconds,
                requireCollectors: opts.requireCollectors,
            });
        } catch (err) {
            audioCheck = { valid: false, reason: err?.message || String(err), integratedLufs: null, truePeakDbtp: null };
        }

        const historicalCoverageCheck = evaluateHistoricalCoverage(coverage, {
            allowSyntheticFixture: opts.allowSynthetic,
            expectedRounds: expectedConfrontations,
        });
        const officialMatchCheck = evaluateOfficialMatchConsistency({
            official: detail,
            renderedState: manifest.latestFinalState,
            renderedRounds: manifest.latestFinalState?.logicalMatchState?.renderedRounds,
        });
        const publicationGates = evaluatePublicationGates({
            captureValid: Boolean(videoCheck) && !videoError,
            audioValid: audioCheck?.valid,
            collectorsValid: collectorCheck?.valid,
            historicalCoverageCheck,
            officialMatchCheck,
            isSyntheticFixture: isSynthetic,
        });

        const report = {
            videoFormat: VIDEO_FORMAT,
            matchId: opts.matchId,
            culture: opts.culture,
            mp4Path: finalMp4Path,
            capturedAtUtc: new Date().toISOString(),
            plan,
            publicationGates,
            videoCheck: videoCheck ?? { valid: false, error: videoError },
            audioCheck,
            collectorCheck,
            historicalCoverageCheck,
            officialMatchCheck,
            officialSummary: officialMatchCheck.officialSummary,
            renderedFinalState: manifest.latestFinalState,
            moneyFlowMetrics: manifest.latestMoneyFlowMetrics,
            audioAudit: audioAuditForCheck,
            audioSchedulerStats: audioRender.stats,
        };
        await writeJsonAtomic(reportPath, report);

        console.log(`CV_FORMAT=${VIDEO_FORMAT}`);
        console.log(`CV_STATUS=${publicationGates.captureValid ? 'captured' : 'capture_failed'}`);
        console.log(`CV_MATCH_ID=${opts.matchId}`);
        console.log(`CV_MP4_PATH=${finalMp4Path}`);
        console.log(`CV_VIDEO_PATH=${finalMp4Path}`);
        console.log(`CV_REPORT_PATH=${reportPath}`);
        console.log(`CV_FRAMES=${videoCheck?.nbFrames || plan.expectedOutputFrames}`);
        console.log(`CV_CAPTURE_VALID=${publicationGates.captureValid ? 1 : 0}`);
        console.log(`CV_AUDIO_VALID=${publicationGates.audioValid ? 1 : 0}`);
        console.log(`CV_AUDIO_LUFS=${audioCheck.integratedLufs}`);
        console.log(`CV_AUDIO_TRUE_PEAK=${audioCheck.truePeakDbtp}`);
        console.log(`CV_COLLECTORS_VALID=${publicationGates.collectorsValid ? 1 : 0}`);
        console.log(`CV_HISTORICAL_COVERAGE_VALID=${publicationGates.historicalCoverageValid ? 1 : 0}`);
        console.log(`CV_OFFICIAL_MATCH_VALID=${publicationGates.officialMatchValid ? 1 : 0}`);
        console.log(`CV_ANGELS_COMPLETED=${manifest.latestMoneyFlowMetrics?.angelCyclesCompleted ?? 0}`);
        console.log(`CV_DEMONS_COMPLETED=${manifest.latestMoneyFlowMetrics?.demonCyclesCompleted ?? 0}`);
        console.log(`CV_COVERED_THIRDS=${manifest.latestMoneyFlowMetrics?.coveredBattleThirds ?? historicalCoverageCheck.coveredThirds ?? 0}`);
        console.log(`CV_PUBLISH_READY=${publicationGates.publishReady ? 1 : 0}`);

        if (!publicationGates.publishReady) {
            console.error(`Arcade Turbo publication gates failed: ${publicationGates.failedGates.join(',')}`);
            process.exitCode = 1;
        }
    } catch (error) {
        console.error(safeRedact(error?.stack || error?.message || String(error)));
        console.log(`CV_FORMAT=${VIDEO_FORMAT}`);
        console.log(`CV_STATUS=capture_failed`);
        console.log(`CV_CAPTURE_VALID=0`);
        console.log(`CV_AUDIO_VALID=0`);
        console.log(`CV_COLLECTORS_VALID=0`);
        console.log(`CV_HISTORICAL_COVERAGE_VALID=0`);
        console.log(`CV_OFFICIAL_MATCH_VALID=0`);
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
