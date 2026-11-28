#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import {
    concatenateMp4Segments,
    frameLuma,
    preserveFailedWebm,
    probeMedia,
    processWebmToMp4,
    publishWithoutOverwrite,
    redactSecret,
    runCommand,
    validateExistingSegmentMp4,
    validateMp4,
    verifyVideoDecode
} from '../arena-pressure/capture-media.mjs';
import {
    candleBattleBrowserlessFunction,
    candleBattleDeterministicFramesFunction,
    candleBattleMetadataFunction
} from './browserless-video-function.mjs';
import {
    DEFAULT_CAPTURE_FPS,
    DEFAULT_CAPTURE_MODE,
    DEFAULT_FINALE_WINDOW_SECONDS,
    DEFAULT_FPS,
    DEFAULT_HEIGHT,
    DEFAULT_JPEG_QUALITY,
    DEFAULT_MAX_PAD_SECONDS,
    DEFAULT_MAX_RETRIES,
    DEFAULT_ROUND_WINDOW_SECONDS,
    DEFAULT_SEGMENT_DURATION_SECONDS,
    DEFAULT_TAIL_PAD_SECONDS,
    DEFAULT_THREADS,
    DEFAULT_WIDTH,
    MAX_FRAME_BUNDLE_BYTES,
    MAX_SEGMENT_DURATION_SECONDS,
    MIN_SEGMENT_DURATION_SECONDS,
    SUPPORTED_CAPTURE_MODES,
    SUPPORTED_CULTURES,
    buildCandleBattlePlan,
    unpackFrameBundle,
    validateCandleBattleMetadata
} from './candle-battle-planner.mjs';

const HTTP_TIMEOUT_MS = 55_000;
const METADATA_HTTP_TIMEOUT_MS = 40_000;
const MAX_WEBM_BYTES = 100 * 1024 * 1024;
const DEFAULT_VIDEO_TRACK_TIMESCALE = 30_000;
const DEFAULT_PRESET = 'veryfast';
const DEFAULT_CRF = 23;

const NON_RETRYABLE_CODES = new Set([
    'TARGET_CONTRACT',
    'SEGMENT_CONTRACT',
    'UNAUTHORIZED_NAVIGATION',
    'MATCH_UNAVAILABLE',
    'MATCH_NOT_FOUND',
    'MATCH_NOT_FINISHED',
    'MATCH_CANCELLED',
    'INVALID_HISTORY',
    'HISTORY_UNAVAILABLE',
    'CAPTURE_CONTRACT_OUTDATED',
    'INVALID_TARGET_DURATION',
    'INVALID_SEGMENT_DURATION',
    'INVALID_CAPTURE_MODE',
    'INVALID_CAPTURE_FPS',
    'INVALID_CULTURE',
    'RESUME_PLAN_MISMATCH',
    'RESUME_NOT_FOUND',
    'OUTPUT_EXISTS'
]);

const FALLBACK_TO_SCREENCAST_CODES = new Set([
    'DETERMINISTIC_STEP_UNSUPPORTED',
    'FRAME_CAPTURE_BUDGET_EXHAUSTED',
    'UNEXPECTED_CONTENT_TYPE',
    'FRAME_HTTP_ERROR',
    'FRAME_HTTP_TIMEOUT',
    'INVALID_FRAME_BUNDLE'
]);

const VALUE_OPTIONS = new Set([
    'match-id',
    'culture',
    'output',
    'resume',
    'run-id',
    'keep-intermediates',
    'max-segments',
    'max-retries',
    'segment-duration',
    'capture-mode',
    'capture-fps',
    'jpeg-quality',
    'threads',
    'round-window',
    'finale-window',
    'tail-pad'
]);

const toolRoot = dirname(fileURLToPath(import.meta.url));
const defaultOutput = resolve(toolRoot, '..', '..', '..', '.codex-artifacts-local', 'candle-battle');
const sharedBrowserlessLock = resolve(toolRoot, '..', '..', '..', '.codex-artifacts-local', 'arena-pressure', 'browserless-preview.lock');

export function strictFrameCount(value, expected) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid MP4 frame count: ${String(value)}`);
    if (value !== expected) throw new Error(`Expected ${expected} frames, got ${value}`);
    return value;
}

function createCaptureError(message, code, retryable = false) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable;
    return error;
}

function safeUrl(raw, name) {
    if (!raw) throw new Error(`${name} is required`);
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${name} must use HTTP or HTTPS`);
    url.username = '';
    url.password = '';
    return url;
}

function collectSecrets(captureKey, browserlessEndpoint, rawBrowserlessUrl) {
    const items = [];
    const add = value => {
        if (typeof value === 'string' && value.length >= 4 && !items.includes(value)) items.push(value);
    };
    if (typeof captureKey === 'string' && captureKey.length > 0) items.push(captureKey);
    if (browserlessEndpoint?.search) items.push(browserlessEndpoint.search);
    if (browserlessEndpoint?.searchParams) {
        for (const value of browserlessEndpoint.searchParams.values()) add(value);
    }
    if (rawBrowserlessUrl) {
        try {
            const raw = new URL(rawBrowserlessUrl);
            add(raw.username);
            add(raw.password);
        } catch {
            // Raw URL was validated before reaching here.
        }
    }
    return items;
}

function navigation(base, culture, matchId) {
    const url = new URL(`/${culture}/tv/candle-battle/${matchId}/match?mode=videoCapture`, base.origin);
    if (url.protocol !== 'https:') throw new Error('Capture base URL must use HTTPS');
    return {
        targetUrl: url.href,
        authorizedNavigation: {
            href: url.href,
            protocol: url.protocol,
            hostname: url.hostname,
            port: url.port,
            pathname: url.pathname,
            search: url.search
        }
    };
}

function extractCaptureCode(text) {
    const match = String(text ?? '').match(/\b(TARGET_CONTRACT|SEGMENT_CONTRACT|UNAUTHORIZED_NAVIGATION|MATCH_UNAVAILABLE|MATCH_NOT_FOUND|MATCH_LOAD_ERROR|MATCH_NOT_FINISHED|MATCH_CANCELLED|HISTORY_UNAVAILABLE|CAPTURE_CONTRACT_OUTDATED|DETERMINISTIC_STEP_UNSUPPORTED|FRAME_CAPTURE_BUDGET_EXHAUSTED|SEGMENT_SEEK_TIMEOUT|SEGMENT_SEEK_FAILED|REPLAY_END_NOT_REACHED|NAV_TIMEOUT|PHASER_TIMEOUT|SCREENCAST_TIMEOUT|FRAME_SCREENSHOT_TIMEOUT)\b/);
    return match ? match[1] : null;
}

function isRetryableError(error) {
    if (!error) return false;
    const code = error.code ?? error.captureCode;
    if (code && NON_RETRYABLE_CODES.has(code)) return false;
    if (error.retryable === false) return false;
    return true;
}

function canFallbackToScreencast(error) {
    const code = error?.code ?? error?.captureCode;
    if (code && NON_RETRYABLE_CODES.has(code)) return false;
    return !code || FALLBACK_TO_SCREENCAST_CODES.has(code) || error?.retryable === true;
}

async function pathExists(filePath) {
    try {
        await access(filePath);
        return true;
    } catch (error) {
        if (error?.code === 'ENOENT') return false;
        throw error;
    }
}

async function writeJsonAtomic(filePath, value) {
    const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await rename(tmpPath, filePath);
}

function parseIntArg(name, raw, min, max) {
    if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) {
        throw new Error(`--${name} must be an integer between ${min} and ${max}.`);
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max) {
        throw new Error(`--${name} must be an integer between ${min} and ${max}.`);
    }
    return value;
}

function parseNumberArg(name, raw, min, max) {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) {
        throw new Error(`--${name} must be a finite number between ${min} and ${max}.`);
    }
    return value;
}

export function parseCandleBattleArgs(argv) {
    const raw = {};
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (!token?.startsWith('--')) throw new Error(`Unsupported argument: ${token ?? ''}`);
        const name = token.slice(2);
        if (!VALUE_OPTIONS.has(name)) throw new Error(`Unsupported option: ${token}`);
        if (raw[name] !== undefined) throw new Error(`Repeated option: ${token}`);
        const next = argv[i + 1];
        if (name === 'keep-intermediates' && (next === undefined || next.startsWith('--'))) {
            raw[name] = 'true';
            continue;
        }
        if (next === undefined || next === '' || next.startsWith('--')) {
            throw new Error(`Missing value for option: ${token}`);
        }
        raw[name] = next;
        i++;
    }
    const matchId = parseIntArg('match-id', raw['match-id'], 1, Number.MAX_SAFE_INTEGER);
    const culture = String(raw.culture ?? 'pt');
    if (!SUPPORTED_CULTURES.has(culture)) throw new Error('Unsupported culture');
    const captureMode = String(raw['capture-mode'] ?? DEFAULT_CAPTURE_MODE);
    if (!SUPPORTED_CAPTURE_MODES.has(captureMode)) throw new Error('Unsupported --capture-mode');
    if (raw.resume && raw['run-id']) throw new Error('--resume and --run-id cannot be used together.');
    if (raw['run-id'] !== undefined && !/^[A-Za-z0-9_-]{4,64}$/.test(raw['run-id'])) {
        throw new Error('--run-id must match [A-Za-z0-9_-]{4,64}.');
    }
    return {
        matchId,
        culture,
        outputRoot: resolve(String(raw.output ?? defaultOutput)),
        resume: raw.resume ?? null,
        runId: raw['run-id'] ?? null,
        keepIntermediates: raw['keep-intermediates'] === 'true' || raw['keep-intermediates'] === '1',
        maxSegments: raw['max-segments'] !== undefined ? parseIntArg('max-segments', raw['max-segments'], 1, 1000) : null,
        maxRetries: raw['max-retries'] !== undefined ? parseIntArg('max-retries', raw['max-retries'], 0, 5) : DEFAULT_MAX_RETRIES,
        segmentDurationSeconds: raw['segment-duration'] !== undefined
            ? parseNumberArg('segment-duration', raw['segment-duration'], MIN_SEGMENT_DURATION_SECONDS, MAX_SEGMENT_DURATION_SECONDS)
            : DEFAULT_SEGMENT_DURATION_SECONDS,
        captureMode,
        captureFps: raw['capture-fps'] !== undefined ? parseIntArg('capture-fps', raw['capture-fps'], 5, 30) : DEFAULT_CAPTURE_FPS,
        jpegQuality: raw['jpeg-quality'] !== undefined ? parseIntArg('jpeg-quality', raw['jpeg-quality'], 60, 95) : DEFAULT_JPEG_QUALITY,
        threads: raw.threads !== undefined ? parseIntArg('threads', raw.threads, 1, 4) : DEFAULT_THREADS,
        roundWindowSeconds: raw['round-window'] !== undefined ? parseNumberArg('round-window', raw['round-window'], 10, 600) : DEFAULT_ROUND_WINDOW_SECONDS,
        finaleWindowSeconds: raw['finale-window'] !== undefined ? parseNumberArg('finale-window', raw['finale-window'], 2, 120) : DEFAULT_FINALE_WINDOW_SECONDS,
        tailPadSeconds: raw['tail-pad'] !== undefined ? parseNumberArg('tail-pad', raw['tail-pad'], 0.1, 2.0) : DEFAULT_TAIL_PAD_SECONDS
    };
}

async function defaultFetchMetadata({ browserlessBaseUrl, targetUrl, authorizedNavigation, captureKey, matchId, width, height, secrets }) {
    const endpoint = new URL(browserlessBaseUrl.href);
    endpoint.pathname = '/function';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(createCaptureError('Browserless metadata timeout.', 'METADATA_TIMEOUT', true)), METADATA_HTTP_TIMEOUT_MS);
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                code: candleBattleMetadataFunction,
                context: { targetUrl, authorizedNavigation, captureKey, matchId, width, height, metadataOnly: true, executionBudgetMs: 30_000 }
            }),
            signal: controller.signal
        });
        const text = await response.text();
        const safe = redactSecret(text, secrets);
        if (!response.ok) {
            const code = extractCaptureCode(safe) ?? 'METADATA_HTTP_ERROR';
            throw createCaptureError(`Browserless HTTP ${response.status}: ${safe.slice(0, 300)}`, code, !NON_RETRYABLE_CODES.has(code) && response.status >= 500);
        }
        const parsed = JSON.parse(text);
        return parsed?.data ?? parsed;
    } finally {
        clearTimeout(timer);
    }
}

async function defaultCaptureSegmentFrames({ browserlessBaseUrl, targetUrl, authorizedNavigation, captureKey, matchId, width, height, segment, totalSegments, captureFps, jpegQuality, secrets }) {
    const endpoint = new URL(browserlessBaseUrl.href);
    endpoint.pathname = '/function';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(createCaptureError(`Browserless frame request timed out for segment ${segment.label}.`, 'FRAME_HTTP_TIMEOUT', true)), HTTP_TIMEOUT_MS);
    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                code: candleBattleDeterministicFramesFunction,
                context: {
                    targetUrl,
                    authorizedNavigation,
                    captureKey,
                    matchId,
                    width,
                    height,
                    captureFps,
                    jpegQuality,
                    executionBudgetMs: 48_000,
                    segment: {
                        index: segment.index,
                        totalSegments,
                        videoStartSeconds: segment.videoStartSeconds,
                        videoEndSeconds: segment.videoEndSeconds,
                        speed: segment.historicalSpeed,
                        roundWindowSeconds: segment.roundWindowSeconds,
                        finaleWindowSeconds: segment.finaleWindowSeconds,
                        isFinalSegment: segment.isFinalSegment
                    }
                }
            }),
            signal: controller.signal
        });
        if (!response.ok) {
            const safe = redactSecret(await response.text().catch(() => ''), secrets);
            const code = extractCaptureCode(safe) ?? 'FRAME_HTTP_ERROR';
            throw createCaptureError(`Browserless HTTP ${response.status}: ${safe.slice(0, 300)}`, code, !NON_RETRYABLE_CODES.has(code));
        }
        const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
        if (contentType.includes('application/octet-stream')) {
            const buffer = Buffer.from(await response.arrayBuffer());
            if (buffer.length > MAX_FRAME_BUNDLE_BYTES) {
                throw createCaptureError('Frame bundle size limit exceeded.', 'FRAME_BUNDLE_TOO_LARGE', false);
            }
            return buffer;
        }
        if (contentType.includes('application/json')) {
            const parsed = await response.json();
            const payload = parsed?.data ?? parsed;
            if (Buffer.isBuffer(payload)) return payload;
            if (payload?.type === 'Buffer' && Array.isArray(payload.data)) return Buffer.from(payload.data);
            if (typeof payload === 'string') return Buffer.from(payload, 'base64');
            throw createCaptureError('Unexpected JSON payload from deterministic frame capture.', 'UNEXPECTED_CONTENT_TYPE', true);
        }
        throw createCaptureError(`Unexpected content type ${contentType || '(missing)'}`, 'UNEXPECTED_CONTENT_TYPE', true);
    } finally {
        clearTimeout(timer);
    }
}

async function defaultCaptureSegmentWebm({ browserlessBaseUrl, targetUrl, authorizedNavigation, captureKey, matchId, width, height, segment, totalSegments, recordingDurationSeconds, outputWebmPartialPath, secrets }) {
    const endpoint = new URL(browserlessBaseUrl.href);
    endpoint.pathname = '/screencast';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(createCaptureError(`Browserless screencast timed out for segment ${segment.label}.`, 'SCREENCAST_HTTP_TIMEOUT', true)), HTTP_TIMEOUT_MS);
    try {
        const durationMs = Math.round(recordingDurationSeconds * 1000);
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                code: candleBattleBrowserlessFunction,
                context: {
                    targetUrl,
                    authorizedNavigation,
                    captureKey,
                    matchId,
                    width,
                    height,
                    durationMs,
                    executionBudgetMs: 48_000,
                    segment: {
                        index: segment.index,
                        totalSegments,
                        videoStartSeconds: segment.videoStartSeconds,
                        videoEndSeconds: segment.videoEndSeconds,
                        speed: segment.historicalSpeed,
                        roundWindowSeconds: segment.roundWindowSeconds,
                        finaleWindowSeconds: segment.finaleWindowSeconds,
                        isFinalSegment: segment.isFinalSegment
                    }
                }
            }),
            signal: controller.signal
        });
        if (!response.ok || !response.body) {
            const safe = redactSecret(await response.text().catch(() => ''), secrets);
            const code = extractCaptureCode(safe) ?? 'SCREENCAST_HTTP_ERROR';
            throw createCaptureError(`Browserless HTTP ${response.status}: ${safe.slice(0, 300)}`, code, !NON_RETRYABLE_CODES.has(code));
        }
        const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
        if (!contentType.includes('video/webm')) {
            throw createCaptureError(`Browserless returned unexpected content type ${contentType || '(missing)'}.`, 'UNEXPECTED_CONTENT_TYPE', true);
        }
        let bytes = 0;
        const limit = new Transform({
            transform(chunk, _encoding, callback) {
                bytes += chunk.length;
                callback(bytes <= MAX_WEBM_BYTES ? null : createCaptureError('WebM size limit exceeded', 'WEBM_SIZE_LIMIT', false), chunk);
            }
        });
        await pipeline(Readable.fromWeb(response.body), limit, createWriteStream(outputWebmPartialPath, { flags: 'wx' }));
        return { bytesReceived: bytes };
    } finally {
        clearTimeout(timer);
    }
}

export async function defaultPipeFramesToFfmpeg(ffmpeg, args, frames) {
    return await new Promise((resolvePromise, rejectPromise) => {
        const child = spawn(ffmpeg, args, { windowsHide: true, shell: false });
        const stderrChunks = [];
        child.stderr?.on('data', chunk => stderrChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        child.on('error', error => {
            error.stderr = Buffer.concat(stderrChunks).toString('utf8').slice(-2000);
            rejectPromise(error);
        });
        child.on('close', (code, signal) => {
            const stderr = Buffer.concat(stderrChunks).toString('utf8');
            if (code === 0) return resolvePromise({ exitCode: 0, stderr });
            const err = new Error(`${ffmpeg} exited with ${code !== null ? `code ${code}` : `signal ${signal ?? 'unknown'}`}: ${stderr.slice(-2000)}`);
            err.exitCode = code ?? 1;
            err.stderr = stderr.slice(-2000);
            rejectPromise(err);
        });
        (async () => {
            try {
                for (const frame of frames) {
                    if (!child.stdin.write(frame)) {
                        await new Promise(resolveDrain => child.stdin.once('drain', resolveDrain));
                    }
                }
                child.stdin.end();
            } catch (writeError) {
                child.stdin.destroy();
                rejectPromise(writeError);
            }
        })();
    });
}

export async function encodeFrameBundleToMp4({
    bundleBuffer,
    outputPath,
    mp4PartialPath = `${outputPath}.partial`,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    fps = DEFAULT_FPS,
    captureFps = DEFAULT_CAPTURE_FPS,
    exactFrames,
    expectedDuration,
    threads = DEFAULT_THREADS,
    preset = DEFAULT_PRESET,
    crf = DEFAULT_CRF,
    videoTrackTimescale = DEFAULT_VIDEO_TRACK_TIMESCALE,
    keyint = DEFAULT_FPS,
    h264Profile = 'high',
    ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg',
    ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe',
    run = runCommand,
    pipeFrames = defaultPipeFramesToFfmpeg,
    log = () => {},
    secrets = []
}) {
    const emit = message => log(redactSecret(message, secrets));
    let createdPartial = false;
    try {
        const { header, frames } = Buffer.isBuffer(bundleBuffer)
            ? unpackFrameBundle(bundleBuffer)
            : bundleBuffer;
        const resolvedCaptureFps = Number(header?.captureFps ?? captureFps);
        const uniqueHashes = new Set();
        for (const frame of frames) {
            uniqueHashes.add(createHash('sha1').update(frame).digest('hex'));
        }
        const capturedUniqueFrames = uniqueHashes.size;
        const realCaptureFps = expectedDuration > 0 ? capturedUniqueFrames / expectedDuration : resolvedCaptureFps;

        if (await pathExists(outputPath)) throw new Error(`Refusing to overwrite existing output file: ${outputPath}`);
        if (await pathExists(mp4PartialPath)) await rm(mp4PartialPath, { force: true });
        await mkdir(dirname(outputPath), { recursive: true });
        await mkdir(dirname(mp4PartialPath), { recursive: true });

        const args = [
            '-n', '-hide_banner', '-loglevel', 'warning',
            '-f', 'image2pipe',
            '-vcodec', 'mjpeg',
            '-framerate', String(resolvedCaptureFps),
            '-i', 'pipe:0',
            '-vf', `scale=${width}:${height}:flags=lanczos:in_range=pc:out_range=tv,setsar=1,fps=${fps},format=yuv420p`,
            '-c:v', 'libx264',
            '-preset', String(preset),
            '-threads', String(threads),
            '-crf', String(crf),
            '-profile:v', String(h264Profile),
            '-g', String(keyint),
            '-keyint_min', String(keyint),
            '-sc_threshold', '0',
            '-color_range', 'tv',
            '-pix_fmt', 'yuv420p',
            '-frames:v', String(exactFrames),
            '-video_track_timescale', String(videoTrackTimescale),
            '-an',
            '-movflags', '+faststart',
            '-f', 'mp4',
            mp4PartialPath
        ];
        emit(`[VIDEO:FRAMES_ENCODE] capturedFrames=${frames.length} uniqueVisualFrames=${capturedUniqueFrames} captureFps=${resolvedCaptureFps} targetFps=${fps} exactFrames=${exactFrames}`);
        createdPartial = true;
        await pipeFrames(ffmpeg, args, frames);
        await verifyVideoDecode(run, ffmpeg, mp4PartialPath);

        const mp4Probe = await probeMedia(run, ffprobe, mp4PartialPath, false);
        const mp4Validation = validateMp4(mp4Probe, {
            width,
            height,
            expectedDuration,
            toleranceSeconds: (1 / fps) + 0.02,
            fps
        });
        const failures = [...mp4Validation.failures];
        if (mp4Validation.frames !== exactFrames) {
            failures.push(`frame count is ${mp4Validation.frames ?? 'missing'}, expected ${exactFrames}`);
        }
        const firstLuma = await frameLuma(run, ffmpeg, mp4PartialPath, 0.1);
        const lastLuma = await frameLuma(run, ffmpeg, mp4PartialPath, Math.max(0, (mp4Validation.duration.seconds ?? expectedDuration) - 0.2));
        if (firstLuma === null || firstLuma < 2) failures.push(`first frame is blank/unreadable (YAVG=${firstLuma})`);
        if (lastLuma === null || lastLuma < 2) failures.push(`last frame is blank/unreadable (YAVG=${lastLuma})`);
        if (failures.length > 0) throw new Error(`MP4 validation failed: ${failures.join('; ')}.`);

        await publishWithoutOverwrite(mp4PartialPath, outputPath);
        createdPartial = false;
        const outStat = await stat(outputPath);
        return {
            header,
            capturedFrames: frames.length,
            capturedUniqueFrames,
            realCaptureFps,
            averageFps: realCaptureFps,
            mp4Bytes: outStat.size,
            mp4Validation: { ...mp4Validation, firstLuma, lastLuma },
            outputPath
        };
    } catch (error) {
        if (createdPartial) await rm(mp4PartialPath, { force: true }).catch(() => {});
        throw error;
    }
}

async function resolveWorkDirectory({ matchId, outputRoot, resumeTarget, explicitRunId }) {
    const runsRoot = resolve(outputRoot, 'runs');
    if (resumeTarget) {
        const candidates = isAbsolute(resumeTarget)
            ? [resumeTarget]
            : [resolve(resumeTarget), resolve(runsRoot, resumeTarget), resolve(runsRoot, `match-${matchId}-${resumeTarget}`)];
        for (const candidate of candidates) {
            const manifestCandidate = resolve(candidate, 'manifest.json');
            if (await pathExists(manifestCandidate)) {
                const manifest = JSON.parse(await readFile(manifestCandidate, 'utf8'));
                if (manifest.matchId !== matchId) {
                    throw createCaptureError(`Resume manifest matchId (${manifest.matchId}) does not match --match-id ${matchId}.`, 'RESUME_PLAN_MISMATCH', false);
                }
                return { isResume: true, runId: String(manifest.runId), workDir: candidate, existingManifest: manifest };
            }
        }
        throw createCaptureError(`Could not find resumable manifest.json for "${resumeTarget}".`, 'RESUME_NOT_FOUND', false);
    }
    const runId = explicitRunId ?? new Date().toISOString().replace(/[-:.]/g, '');
    const workDir = resolve(runsRoot, `match-${matchId}-${runId}`);
    if (await pathExists(workDir)) {
        throw createCaptureError(`Run directory already exists (${workDir}). Pass --resume ${runId} to resume.`, 'RUN_DIR_EXISTS', false);
    }
    return { isResume: false, runId, workDir, existingManifest: null };
}

export async function runCandleBattleCapture(options) {
    const {
        matchId,
        culture = 'pt',
        browserlessBaseUrl = null,
        captureBaseUrl = null,
        captureKey = null,
        secrets = [],
        width = DEFAULT_WIDTH,
        height = DEFAULT_HEIGHT,
        fps = DEFAULT_FPS,
        threads = DEFAULT_THREADS,
        maxRetries = DEFAULT_MAX_RETRIES,
        maxSegments = null,
        segmentDurationSeconds = DEFAULT_SEGMENT_DURATION_SECONDS,
        roundWindowSeconds = DEFAULT_ROUND_WINDOW_SECONDS,
        finaleWindowSeconds = DEFAULT_FINALE_WINDOW_SECONDS,
        tailPadSeconds = DEFAULT_TAIL_PAD_SECONDS,
        captureMode = DEFAULT_CAPTURE_MODE,
        captureFps = DEFAULT_CAPTURE_FPS,
        jpegQuality = DEFAULT_JPEG_QUALITY,
        outputRoot = defaultOutput,
        runId: explicitRunId = null,
        resume = null,
        keepIntermediates = false,
        ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg',
        ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe',
        run = runCommand,
        pipeFrames = defaultPipeFramesToFfmpeg,
        fetchMetadata = defaultFetchMetadata,
        captureSegmentFrames = defaultCaptureSegmentFrames,
        captureSegmentWebm = defaultCaptureSegmentWebm,
        sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms)),
        now = () => new Date(),
        onLog = null
    } = options;

    const resolvedOutputRoot = resolve(outputRoot);
    const localLockPath = resolve(resolvedOutputRoot, 'browserless-preview.lock');
    const useGlobalSharedLock = Boolean(browserlessBaseUrl) && resolve(sharedBrowserlessLock) !== localLockPath;
    const notes = [];
    let localLock = null;
    let globalLock = null;
    let manifestPath = null;
    let manifest = null;
    let logPath = resolve(resolvedOutputRoot, `candle-battle-match-${matchId}-error-${Date.now()}.log`);

    const log = message => {
        const safe = redactSecret(message, secrets);
        const line = `${now().toISOString()} ${safe}`;
        notes.push(line);
        if (typeof onLog === 'function') onLog(line, safe);
        else console.log(line);
    };

    try {
        await mkdir(resolvedOutputRoot, { recursive: true });
        if (useGlobalSharedLock) {
            await mkdir(dirname(sharedBrowserlessLock), { recursive: true });
            globalLock = await open(sharedBrowserlessLock, 'wx').catch(() => {
                throw createCaptureError('capture_busy', 'CAPTURE_BUSY', false);
            });
            await globalLock.writeFile(JSON.stringify({ kind: 'candle-battle', matchId, pid: process.pid, startedAt: now().toISOString() }));
        }
        localLock = await open(localLockPath, 'wx').catch(() => {
            throw createCaptureError(`Another Browserless capture is active (${localLockPath}).`, 'CAPTURE_LOCKED', false);
        });
        await localLock.writeFile(JSON.stringify({ kind: 'candle-battle', matchId, pid: process.pid, startedAt: now().toISOString() }));

        await run(ffmpeg, ['-version']);
        await run(ffprobe, ['-version']);

        const nav = captureBaseUrl ? navigation(captureBaseUrl, culture, matchId) : { targetUrl: null, authorizedNavigation: null };
        const workInfo = await resolveWorkDirectory({ matchId, outputRoot: resolvedOutputRoot, resumeTarget: resume, explicitRunId });
        const runId = workInfo.runId;
        const workDir = workInfo.workDir;
        const segmentsDir = resolve(workDir, 'segments');
        const concatManifestPath = resolve(workDir, 'concat-list.txt');
        manifestPath = resolve(workDir, 'manifest.json');

        log(`[CANDLE_CAPTURE:START] matchId=${matchId} runId=${runId} resume=${workInfo.isResume} mode=${captureMode} captureFps=${captureFps}`);

        const rawMetadata = await fetchMetadata({
            matchId, culture, browserlessBaseUrl, targetUrl: nav.targetUrl,
            authorizedNavigation: nav.authorizedNavigation, captureKey, width, height, secrets
        });
        const metadata = validateCandleBattleMetadata(rawMetadata);
        const plan = buildCandleBattlePlan({
            matchId,
            historicalDurationSeconds: metadata.historicalDurationSeconds,
            historyPoints: metadata.historyPoints,
            roundWindowSeconds,
            finaleWindowSeconds,
            segmentDurationSeconds,
            maxSegments,
            width,
            height,
            fps,
            captureMode,
            captureFps,
            culture,
            tailPadSeconds
        });

        const suffix = plan.isPartialValidationRun ? `partial-${plan.selectedSegmentCount}of${plan.totalSegments}` : 'full';
        const prefix = `candle-battle-match-${matchId}-${suffix}-${runId}`;
        const finalMp4Path = resolve(resolvedOutputRoot, `${prefix}.mp4`);
        const finalMp4PartialPath = resolve(workDir, `${prefix}.mp4.partial`);
        const finalReportPath = resolve(resolvedOutputRoot, `${prefix}.json`);
        logPath = resolve(resolvedOutputRoot, `${prefix}.log`);

        if (await pathExists(finalMp4Path) || await pathExists(finalReportPath)) {
            throw createCaptureError(`Refusing to overwrite existing output artifacts for ${prefix}.`, 'OUTPUT_EXISTS', false);
        }

        if (workInfo.isResume) {
            if (workInfo.existingManifest.planFingerprint !== plan.planFingerprint) {
                throw createCaptureError(`Resume plan mismatch: stored fingerprint ${workInfo.existingManifest.planFingerprint} differs from current ${plan.planFingerprint}.`, 'RESUME_PLAN_MISMATCH', false);
            }
            manifest = { ...workInfo.existingManifest, status: 'in_progress', updatedAtUtc: now().toISOString() };
        } else {
            await mkdir(segmentsDir, { recursive: true });
            manifest = {
                schemaVersion: 2,
                kind: 'candle-battle',
                contractVersion: 2,
                runId,
                matchId,
                status: 'in_progress',
                planFingerprint: plan.planFingerprint,
                createdAtUtc: now().toISOString(),
                updatedAtUtc: now().toISOString(),
                metadata,
                plan: {
                    culture: plan.culture,
                    width: plan.width,
                    height: plan.height,
                    fps: plan.fps,
                    captureMode: plan.captureMode,
                    captureFps: plan.captureFps,
                    historicalDurationSeconds: plan.historicalDurationSeconds,
                    roundWindowSeconds: plan.roundWindowSeconds,
                    finaleWindowSeconds: plan.finaleWindowSeconds,
                    requestedTargetDurationSeconds: plan.requestedTargetDurationSeconds,
                    effectiveTargetDurationSeconds: plan.effectiveTargetDurationSeconds,
                    segmentDurationSeconds: plan.segmentDurationSeconds,
                    tailPadSeconds: plan.tailPadSeconds,
                    replaySpeed: plan.replaySpeed,
                    totalTargetFrames: plan.totalTargetFrames,
                    totalSegments: plan.totalSegments,
                    selectedSegmentCount: plan.selectedSegmentCount,
                    selectedTargetFrames: plan.selectedTargetFrames,
                    selectedVideoDurationSeconds: plan.selectedVideoDurationSeconds,
                    isPartialValidationRun: plan.isPartialValidationRun
                },
                segments: plan.selectedSegments.map(seg => ({
                    index: seg.index,
                    label: seg.label,
                    phase: seg.phase,
                    captureMode: null,
                    status: 'pending',
                    attempts: 0,
                    startFrame: seg.startFrame,
                    endFrame: seg.endFrame,
                    targetFrames: seg.targetFrames,
                    videoStartSeconds: seg.videoStartSeconds,
                    videoEndSeconds: seg.videoEndSeconds,
                    videoDurationSeconds: seg.videoDurationSeconds,
                    recordingDurationSeconds: seg.recordingDurationSeconds,
                    historicalStartSeconds: seg.historicalStartSeconds,
                    historicalEndSeconds: seg.historicalEndSeconds,
                    isFinalSegment: seg.isFinalSegment,
                    mp4FileName: `segment-${seg.label}.mp4`,
                    webmDurationSeconds: null,
                    mp4DurationSeconds: null,
                    mp4Frames: null,
                    mp4Bytes: null,
                    capturedUniqueFrames: null,
                    effectiveCaptureFps: null,
                    averageFps: null,
                    trimmedSeconds: null,
                    paddedSeconds: null,
                    lastError: null
                })),
                output: null
            };
        }
        await writeJsonAtomic(manifestPath, manifest);

        log(
            `[CANDLE_CAPTURE:PLAN_READY] matchId=${matchId}`
            + ` historicalDuration=${plan.historicalDurationSeconds.toFixed(3)}`
            + ` roundWindow=${plan.roundWindowSeconds} finaleWindow=${plan.finaleWindowSeconds}`
            + ` historicalSpeed=${plan.replaySpeed.toFixed(4)}x`
            + ` segments=${plan.selectedSegmentCount}`
        );

        let segmentsReused = 0;
        let segmentsCaptured = 0;
        let forceScreencastFallback = false;
        const segmentMp4Paths = [];

        for (let idx = 0; idx < plan.selectedSegments.length; idx++) {
            const seg = plan.selectedSegments[idx];
            const entry = manifest.segments[idx];
            const segMp4Path = resolve(segmentsDir, entry.mp4FileName);
            const segMp4PartialPath = resolve(segmentsDir, `${entry.mp4FileName}.partial`);
            const segWebmPartialPath = resolve(segmentsDir, `segment-${seg.label}.webm.partial`);
            const segWebmPath = resolve(segmentsDir, `segment-${seg.label}.webm`);

            if (workInfo.isResume && entry.status === 'completed') {
                const check = await validateExistingSegmentMp4({
                    filePath: segMp4Path,
                    width: plan.width,
                    height: plan.height,
                    fps: plan.fps,
                    expectedFrames: seg.targetFrames,
                    expectedDuration: seg.videoDurationSeconds,
                    toleranceSeconds: (1 / plan.fps) + 0.02,
                    ffmpeg,
                    ffprobe,
                    run
                });
                if (check.valid) {
                    segmentsReused += 1;
                    segmentMp4Paths.push(segMp4Path);
                    log(`[CANDLE_CAPTURE:SEGMENT_REUSED] matchId=${matchId} segment=${seg.label}/${String(plan.totalSegments).padStart(2, '0')} frames=${check.validation.frames}`);
                    continue;
                }
                entry.status = 'pending';
                await rm(segMp4Path, { force: true }).catch(() => {});
            }

            const totalAttempts = 1 + maxRetries;
            let completedSegment = false;
            let lastSegmentError = null;

            for (let attempt = 1; attempt <= totalAttempts; attempt++) {
                entry.status = 'running';
                entry.attempts += 1;
                manifest.updatedAtUtc = now().toISOString();
                await writeJsonAtomic(manifestPath, manifest);

                await rm(segWebmPartialPath, { force: true }).catch(() => {});
                await rm(segWebmPath, { force: true }).catch(() => {});
                await rm(segMp4PartialPath, { force: true }).catch(() => {});
                await rm(segMp4Path, { force: true }).catch(() => {});

                let receivedWebm = false;
                try {
                    const useFrames = (captureMode === 'frames') || (captureMode === 'auto' && !forceScreencastFallback);
                    let usedMode = useFrames ? 'frames' : 'screencast';
                    let frameResult = null;
                    let webmResult = null;

                    if (useFrames) {
                        try {
                            log(`[CANDLE_CAPTURE:SEGMENT_START] matchId=${matchId} segment=${seg.label}/${String(plan.totalSegments).padStart(2, '0')} attempt=${attempt}/${totalAttempts} mode=frames phase=${seg.phase} video=${seg.videoStartSeconds}..${seg.videoEndSeconds}s history=${seg.historicalStartSeconds.toFixed(1)}..${seg.historicalEndSeconds.toFixed(1)}s`);
                            const bundleBuffer = await captureSegmentFrames({
                                matchId, culture, browserlessBaseUrl, targetUrl: nav.targetUrl, authorizedNavigation: nav.authorizedNavigation,
                                captureKey, width: plan.width, height: plan.height, segment: seg, totalSegments: plan.totalSegments,
                                captureFps, jpegQuality, secrets
                            });
                            frameResult = await encodeFrameBundleToMp4({
                                bundleBuffer,
                                outputPath: segMp4Path,
                                mp4PartialPath: segMp4PartialPath,
                                width: plan.width,
                                height: plan.height,
                                fps: plan.fps,
                                captureFps,
                                exactFrames: seg.targetFrames,
                                expectedDuration: seg.videoDurationSeconds,
                                threads,
                                ffmpeg,
                                ffprobe,
                                run,
                                pipeFrames,
                                log,
                                secrets
                            });
                        } catch (frameError) {
                            if (captureMode === 'auto' && canFallbackToScreencast(frameError)) {
                                if ((frameError.code ?? frameError.captureCode) === 'DETERMINISTIC_STEP_UNSUPPORTED') {
                                    forceScreencastFallback = true;
                                }
                                log(`[CANDLE_CAPTURE:MODE_FALLBACK] segment=${seg.label} from=frames to=screencast reason=${redactSecret(frameError.message, secrets)}`);
                                await rm(segMp4PartialPath, { force: true }).catch(() => {});
                                await rm(segMp4Path, { force: true }).catch(() => {});
                                usedMode = 'screencast';
                            } else {
                                throw frameError;
                            }
                        }
                    }

                    if (usedMode === 'screencast') {
                        log(`[CANDLE_CAPTURE:SEGMENT_START] matchId=${matchId} segment=${seg.label}/${String(plan.totalSegments).padStart(2, '0')} attempt=${attempt}/${totalAttempts} mode=screencast phase=${seg.phase} video=${seg.videoStartSeconds}..${seg.videoEndSeconds}s history=${seg.historicalStartSeconds.toFixed(1)}..${seg.historicalEndSeconds.toFixed(1)}s`);
                        await captureSegmentWebm({
                            matchId, culture, browserlessBaseUrl, targetUrl: nav.targetUrl, authorizedNavigation: nav.authorizedNavigation,
                            captureKey, width: plan.width, height: plan.height, segment: seg, totalSegments: plan.totalSegments,
                            recordingDurationSeconds: seg.recordingDurationSeconds, outputWebmPartialPath: segWebmPartialPath, attempt, secrets
                        });
                        receivedWebm = await pathExists(segWebmPartialPath);
                        const maxPadFrames = Math.ceil(DEFAULT_MAX_PAD_SECONDS * plan.fps);
                        const minWebmDurationSeconds = Math.max(1.0, seg.videoDurationSeconds - DEFAULT_MAX_PAD_SECONDS);
                        webmResult = await processWebmToMp4({
                            inputPath: segWebmPartialPath,
                            outputPath: segMp4Path,
                            mp4PartialPath: segMp4PartialPath,
                            width: plan.width,
                            height: plan.height,
                            fps: plan.fps,
                            expectedDuration: seg.recordingDurationSeconds,
                            toleranceSeconds: Math.max(2.0, DEFAULT_MAX_PAD_SECONDS + plan.tailPadSeconds + 0.5),
                            threads,
                            preset: DEFAULT_PRESET,
                            crf: DEFAULT_CRF,
                            exactFrames: seg.targetFrames,
                            maxPadFrames,
                            normalizeTimestamps: true,
                            videoTrackTimescale: DEFAULT_VIDEO_TRACK_TIMESCALE,
                            keyint: plan.fps,
                            h264Profile: 'high',
                            mp4ExpectedDuration: seg.videoDurationSeconds,
                            mp4ToleranceSeconds: (1 / plan.fps) + 0.02,
                            minWebmDurationSeconds,
                            ffmpeg,
                            ffprobe,
                            run,
                            log,
                            secrets,
                            onWebmValidated: async () => {
                                if (keepIntermediates) {
                                    await rename(segWebmPartialPath, segWebmPath);
                                    return segWebmPath;
                                }
                                return segWebmPartialPath;
                            }
                        });
                        if (!keepIntermediates) await rm(segWebmPartialPath, { force: true }).catch(() => {});
                    }

                    if (usedMode === 'frames' && frameResult) {
                        entry.captureMode = 'frames';
                        entry.webmDurationSeconds = null;
                        entry.mp4DurationSeconds = frameResult.mp4Validation.duration.seconds ?? seg.videoDurationSeconds;
                        entry.mp4Frames = frameResult.mp4Validation.frames;
                        entry.mp4Bytes = frameResult.mp4Bytes;
                        entry.capturedUniqueFrames = frameResult.capturedUniqueFrames;
                        entry.effectiveCaptureFps = frameResult.realCaptureFps;
                        entry.averageFps = frameResult.averageFps;
                        entry.trimmedSeconds = 0;
                        entry.paddedSeconds = 0;
                    } else if (webmResult) {
                        const webmDuration = webmResult.webmValidation.duration.seconds ?? seg.videoDurationSeconds;
                        const mp4Duration = webmResult.mp4Validation.duration.seconds ?? seg.videoDurationSeconds;
                        entry.captureMode = 'screencast';
                        entry.webmDurationSeconds = webmDuration;
                        entry.mp4DurationSeconds = mp4Duration;
                        entry.mp4Frames = webmResult.mp4Validation.frames;
                        entry.mp4Bytes = webmResult.mp4Bytes;
                        entry.capturedUniqueFrames = webmResult.timing.frameCount;
                        entry.effectiveCaptureFps = webmResult.timing.effectiveCaptureFps;
                        entry.averageFps = webmResult.timing.averageFps;
                        entry.trimmedSeconds = Math.max(0, webmDuration - mp4Duration);
                        entry.paddedSeconds = Math.max(0, mp4Duration - webmDuration);
                    }

                    entry.status = 'completed';
                    entry.lastError = null;
                    manifest.updatedAtUtc = now().toISOString();
                    await writeJsonAtomic(manifestPath, manifest);

                    log(
                        `[CANDLE_CAPTURE:SEGMENT_COMPLETE] matchId=${matchId}`
                        + ` segment=${seg.label}/${String(plan.totalSegments).padStart(2, '0')}`
                        + ` mode=${entry.captureMode}`
                        + ` realCaptureFps=${Number(entry.effectiveCaptureFps ?? 0).toFixed(2)}`
                        + ` uniqueFrames=${entry.capturedUniqueFrames ?? 'na'}`
                        + ` mp4Frames=${entry.mp4Frames}`
                    );

                    segmentsCaptured += 1;
                    segmentMp4Paths.push(segMp4Path);
                    completedSegment = true;
                    break;
                } catch (error) {
                    lastSegmentError = error;
                    if (receivedWebm && await pathExists(segWebmPartialPath)) {
                        const failedPath = resolve(segmentsDir, `segment-${seg.label}.failed-attempt-${entry.attempts}.webm`);
                        await preserveFailedWebm(segWebmPartialPath, failedPath).catch(() => {});
                    } else {
                        await rm(segWebmPartialPath, { force: true }).catch(() => {});
                    }
                    await rm(segMp4PartialPath, { force: true }).catch(() => {});
                    entry.status = 'failed';
                    entry.lastError = redactSecret(String(error?.message ?? error).replace(/\s+/g, ' ').trim(), secrets);
                    manifest.updatedAtUtc = now().toISOString();
                    await writeJsonAtomic(manifestPath, manifest);

                    const retryable = isRetryableError(error);
                    log(`[CANDLE_CAPTURE:SEGMENT_FAILED] matchId=${matchId} segment=${seg.label} attempt=${attempt}/${totalAttempts} retryable=${retryable} reason=${entry.lastError}`);
                    if (!retryable || attempt >= totalAttempts) throw error;
                    await sleep(attempt * 2000);
                }
            }
            if (!completedSegment && lastSegmentError) throw lastSegmentError;
        }

        const assembly = await concatenateMp4Segments({
            segmentPaths: segmentMp4Paths,
            manifestPath: concatManifestPath,
            outputPath: finalMp4Path,
            partialOutputPath: finalMp4PartialPath,
            width: plan.width,
            height: plan.height,
            fps: plan.fps,
            expectedFrames: plan.selectedTargetFrames,
            expectedDuration: plan.selectedVideoDurationSeconds,
            maxDurationDeviationSeconds: Math.max(0.1, 2 / plan.fps),
            threads,
            preset: DEFAULT_PRESET,
            crf: DEFAULT_CRF,
            videoTrackTimescale: DEFAULT_VIDEO_TRACK_TIMESCALE,
            ffmpeg,
            ffprobe,
            run,
            log,
            secrets
        });

        const v = assembly.validation;
        strictFrameCount(v.frames, plan.selectedTargetFrames);
        const totalCapturedDuration = manifest.segments.reduce((sum, item) => sum + Number(item.mp4DurationSeconds ?? 0), 0);
        const totalUniqueFrames = manifest.segments.reduce((sum, item) => sum + Number(item.capturedUniqueFrames ?? 0), 0);
        const realCaptureFps = totalCapturedDuration > 0 ? totalUniqueFrames / totalCapturedDuration : 0;
        const usedModes = [...new Set(manifest.segments.map(s => s.captureMode).filter(Boolean))];
        const captureModeUsed = usedModes.length === 1 ? usedModes[0] : usedModes.join('+');

        const report = {
            schemaVersion: 2,
            kind: 'candle-battle',
            contractVersion: 2,
            status: 'validated',
            runId,
            matchId,
            culture: plan.culture,
            leftSymbol: metadata.leftSymbol,
            rightSymbol: metadata.rightSymbol,
            officialResult: metadata.officialResult,
            officialScore: metadata.officialScore,
            captureModeRequested: captureMode,
            captureModeUsed,
            timeline: {
                roundWindowSeconds: plan.roundWindowSeconds,
                finaleWindowSeconds: plan.finaleWindowSeconds,
                totalSeconds: plan.effectiveTargetDurationSeconds,
                historicalSpeed: plan.replaySpeed
            },
            historicalDurationSeconds: plan.historicalDurationSeconds,
            historyPoints: plan.historyPoints,
            requestedTargetDurationSeconds: plan.requestedTargetDurationSeconds,
            effectiveTargetDurationSeconds: plan.effectiveTargetDurationSeconds,
            replaySpeed: plan.replaySpeed,
            isPartialValidationRun: plan.isPartialValidationRun,
            plannedSegments: plan.totalSegments,
            selectedSegments: plan.selectedSegmentCount,
            completedSegments: manifest.segments.filter(item => item.status === 'completed').length,
            segmentsReused,
            segmentsCaptured,
            assemblyStrategy: assembly.strategy,
            outputPath: finalMp4Path,
            reportPath: finalReportPath,
            logPath,
            manifestPath,
            validationStatus: 'validated',
            outputCodec: v.stream.codec_name,
            width: v.stream.width,
            height: v.stream.height,
            outputFps: v.stream.avg_frame_rate,
            realCaptureFps: Number(realCaptureFps.toFixed(2)),
            frameDuplicationRatio: realCaptureFps > 0 ? Number((plan.fps / realCaptureFps).toFixed(2)) : null,
            outputPixelFormat: v.stream.pix_fmt,
            faststart: v.faststart,
            finalDurationSeconds: v.duration.seconds,
            expectedDurationSeconds: plan.selectedVideoDurationSeconds,
            finalFrames: v.frames,
            expectedFrames: plan.selectedTargetFrames,
            maxFrameGapMs: v.maxGapMs,
            firstLuma: v.firstLuma,
            midLuma: v.midLuma,
            lastLuma: v.lastLuma,
            mp4Bytes: assembly.mp4Bytes,
            assemblyDurationSeconds: assembly.assemblyDurationSeconds,
            segments: manifest.segments.map(item => ({
                index: item.index,
                label: item.label,
                phase: item.phase,
                captureMode: item.captureMode,
                status: item.status,
                attempts: item.attempts,
                videoStartSeconds: item.videoStartSeconds,
                videoEndSeconds: item.videoEndSeconds,
                historicalStartSeconds: item.historicalStartSeconds,
                historicalEndSeconds: item.historicalEndSeconds,
                targetFrames: item.targetFrames,
                mp4Frames: item.mp4Frames,
                capturedUniqueFrames: item.capturedUniqueFrames,
                realCaptureFps: item.effectiveCaptureFps,
                averageFps: item.averageFps,
                webmDurationSeconds: item.webmDurationSeconds,
                mp4DurationSeconds: item.mp4DurationSeconds,
                trimmedSeconds: item.trimmedSeconds,
                paddedSeconds: item.paddedSeconds
            })),
            generatedAtUtc: now().toISOString()
        };

        await writeFile(finalReportPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
        manifest.status = 'completed';
        manifest.updatedAtUtc = now().toISOString();
        manifest.output = { mp4Path: finalMp4Path, reportPath: finalReportPath, logPath };
        await writeJsonAtomic(manifestPath, manifest);

        if (!keepIntermediates) {
            await rm(segmentsDir, { recursive: true, force: true }).catch(() => {});
            await rm(concatManifestPath, { force: true }).catch(() => {});
        }
        log(`[CANDLE_CAPTURE:COMPLETE] matchId=${matchId} mode=${captureModeUsed} realCaptureFps=${realCaptureFps.toFixed(2)} output=${finalMp4Path}`);
        return report;
    } catch (error) {
        if (manifest && manifestPath) {
            manifest.status = 'failed';
            manifest.updatedAtUtc = now().toISOString();
            await writeJsonAtomic(manifestPath, manifest).catch(() => {});
        }
        notes.push(`${now().toISOString()} FATAL ${redactSecret(error?.stack ?? error?.message ?? error, secrets)}`);
        throw error;
    } finally {
        if (localLock) await localLock.close().catch(() => {});
        if (localLock) await rm(localLockPath, { force: true }).catch(() => {});
        if (globalLock) await globalLock.close().catch(() => {});
        if (globalLock) await rm(sharedBrowserlessLock, { force: true }).catch(() => {});
        await mkdir(dirname(logPath), { recursive: true }).catch(() => {});
        await writeFile(logPath, `${notes.join('\n')}\n`, 'utf8').catch(() => {});
    }
}

async function main() {
    const args = parseCandleBattleArgs(process.argv.slice(2));
    const rawBrowserless = process.env.ARENA_PRESSURE_BROWSERLESS_URL;
    const captureKey = process.env.ARENA_PRESSURE_CAPTURE_KEY;
    const browserlessBaseUrl = safeUrl(rawBrowserless, 'ARENA_PRESSURE_BROWSERLESS_URL');
    const captureBaseUrl = safeUrl(process.env.ARENA_PRESSURE_CAPTURE_BASE_URL, 'ARENA_PRESSURE_CAPTURE_BASE_URL');
    if (!captureKey?.trim()) throw new Error('ARENA_PRESSURE_CAPTURE_KEY is required');
    const secrets = collectSecrets(captureKey, browserlessBaseUrl, rawBrowserless);
    await mkdir(args.outputRoot, { recursive: true });
    const report = await runCandleBattleCapture({
        ...args,
        browserlessBaseUrl,
        captureBaseUrl,
        captureKey,
        secrets
    });
    const complete = !report.isPartialValidationRun;
    console.log(`CV_STATUS=${complete ? 'captured' : 'partial_validated'}\nCV_MATCH_ID=${args.matchId}\nCV_VIDEO_PATH=${report.outputPath}\nCV_WEBM_PATH=segmented\nCV_REPORT_PATH=${report.reportPath}\nCV_FRAMES=${report.finalFrames}\nCV_REAL_CAPTURE_FPS=${report.realCaptureFps}\nCV_PUBLISH_READY=${complete ? 1 : 0}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(error => {
        console.error(error.message);
        console.log('CV_STATUS=capture_failed\nCV_PUBLISH_READY=0');
        process.exitCode = 1;
    });
}
