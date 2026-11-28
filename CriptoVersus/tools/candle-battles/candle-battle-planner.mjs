import { createHash } from 'node:crypto';

export const DEFAULT_ROUND_WINDOW_SECONDS = 100;
export const DEFAULT_FINALE_WINDOW_SECONDS = 20;
export const DEFAULT_TARGET_DURATION_SECONDS = DEFAULT_ROUND_WINDOW_SECONDS + DEFAULT_FINALE_WINDOW_SECONDS;
export const DEFAULT_SEGMENT_DURATION_SECONDS = 10;
export const MIN_SEGMENT_DURATION_SECONDS = 5;
export const MAX_SEGMENT_DURATION_SECONDS = 15;
export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;
export const DEFAULT_FPS = 30;
export const DEFAULT_CAPTURE_FPS = 15;
export const DEFAULT_JPEG_QUALITY = 88;
export const DEFAULT_THREADS = 2;
export const DEFAULT_MAX_RETRIES = 2;
export const DEFAULT_TAIL_PAD_SECONDS = 0.5;
export const DEFAULT_MAX_PAD_SECONDS = 1.0;
export const DEFAULT_CAPTURE_MODE = 'auto';
export const SUPPORTED_CAPTURE_MODES = new Set(['auto', 'frames', 'screencast']);
export const SUPPORTED_CULTURES = new Set(['en', 'pt', 'zh', 'es', 'fr', 'de', 'it', 'ja', 'hi']);
export const CBFR_MAGIC = 'CBFR';
export const MAX_FRAME_BUNDLE_BYTES = 100 * 1024 * 1024;

function plannerError(message, code, retryable = false) {
    const error = new Error(message);
    error.code = code;
    error.retryable = retryable;
    return error;
}

export function validateCandleBattleMetadata(metadata) {
    if (!metadata || typeof metadata !== 'object' || metadata.found === false) {
        throw plannerError('Candle Battle match was not found.', 'MATCH_NOT_FOUND', false);
    }
    if (metadata.pageError) {
        throw plannerError(`Candle Battle page reported an error (${metadata.pageState ?? 'error'}).`, 'MATCH_LOAD_ERROR', true);
    }
    if (metadata.isFinished !== true) {
        throw plannerError('Candle Battle match is not finished.', 'MATCH_NOT_FINISHED', false);
    }
    if (metadata.officialResult === 'cancelled') {
        throw plannerError('Candle Battle match was cancelled.', 'MATCH_CANCELLED', false);
    }
    const historyPoints = Number(metadata.historyPoints);
    if (!Number.isSafeInteger(historyPoints) || historyPoints < 1) {
        throw plannerError('Candle Battle match has no confirmed rounds.', 'HISTORY_UNAVAILABLE', false);
    }
    const historicalDurationSeconds = Number(metadata.historySpanSeconds ?? metadata.durationSeconds ?? metadata.historicalDurationSeconds);
    if (!Number.isFinite(historicalDurationSeconds) || historicalDurationSeconds < 1) {
        throw plannerError('Candle Battle match has invalid historical duration.', 'INVALID_HISTORY', false);
    }
    if (metadata.supportsSegmentedCapture === false) {
        throw plannerError('Deployed Candle Battle capture page lacks segmented capture support.', 'CAPTURE_CONTRACT_OUTDATED', false);
    }
    return {
        historicalDurationSeconds,
        historyPoints,
        officialResult: metadata.officialResult ?? 'finished',
        leftSymbol: typeof metadata.leftSymbol === 'string' ? metadata.leftSymbol : null,
        rightSymbol: typeof metadata.rightSymbol === 'string' ? metadata.rightSymbol : null,
        officialScore: metadata.officialScore && typeof metadata.officialScore === 'object'
            ? {
                left: Number(metadata.officialScore.left ?? 0),
                right: Number(metadata.officialScore.right ?? 0)
            }
            : null
    };
}

function allocateSegmentFrameCounts(totalTargetFrames, segmentDurationSeconds, fps) {
    const nominalFrames = Math.max(fps, Math.round(segmentDurationSeconds * fps));
    if (totalTargetFrames <= nominalFrames) {
        return [totalTargetFrames];
    }

    const counts = [];
    let remaining = totalTargetFrames;
    while (remaining > 0) {
        const take = Math.min(nominalFrames, remaining);
        counts.push(take);
        remaining -= take;
    }

    const minTailFrames = Math.round(2 * fps);
    if (counts.length >= 2 && counts[counts.length - 1] < minTailFrames) {
        const combined = counts[counts.length - 2] + counts[counts.length - 1];
        const firstHalf = Math.floor(combined / 2);
        counts[counts.length - 2] = firstHalf;
        counts[counts.length - 1] = combined - firstHalf;
    }
    return counts;
}

export function buildCandleBattlePlan({
    matchId,
    historicalDurationSeconds,
    historyPoints,
    roundWindowSeconds = DEFAULT_ROUND_WINDOW_SECONDS,
    finaleWindowSeconds = DEFAULT_FINALE_WINDOW_SECONDS,
    segmentDurationSeconds = DEFAULT_SEGMENT_DURATION_SECONDS,
    maxSegments = null,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    fps = DEFAULT_FPS,
    captureMode = DEFAULT_CAPTURE_MODE,
    captureFps = DEFAULT_CAPTURE_FPS,
    culture = 'pt',
    tailPadSeconds = DEFAULT_TAIL_PAD_SECONDS
}) {
    if (!Number.isSafeInteger(matchId) || matchId <= 0) {
        throw plannerError('matchId must be a positive safe integer.', 'INVALID_MATCH_ID', false);
    }
    if (!Number.isFinite(historicalDurationSeconds) || historicalDurationSeconds < 1) {
        throw plannerError('historicalDurationSeconds must be >= 1.', 'INVALID_HISTORY', false);
    }
    if (!Number.isSafeInteger(historyPoints) || historyPoints < 1) {
        throw plannerError('historyPoints must be >= 1.', 'HISTORY_UNAVAILABLE', false);
    }
    if (!Number.isFinite(roundWindowSeconds) || roundWindowSeconds < 10 || roundWindowSeconds > 600) {
        throw plannerError('roundWindowSeconds must be between 10 and 600.', 'INVALID_TARGET_DURATION', false);
    }
    if (!Number.isFinite(finaleWindowSeconds) || finaleWindowSeconds < 2 || finaleWindowSeconds > 120) {
        throw plannerError('finaleWindowSeconds must be between 2 and 120.', 'INVALID_TARGET_DURATION', false);
    }
    if (!Number.isFinite(segmentDurationSeconds) || segmentDurationSeconds < MIN_SEGMENT_DURATION_SECONDS || segmentDurationSeconds > MAX_SEGMENT_DURATION_SECONDS) {
        throw plannerError(`segmentDurationSeconds must be between ${MIN_SEGMENT_DURATION_SECONDS} and ${MAX_SEGMENT_DURATION_SECONDS}.`, 'INVALID_SEGMENT_DURATION', false);
    }
    if (!Number.isSafeInteger(width) || width < 320 || width > 1920 || width % 2 !== 0
        || !Number.isSafeInteger(height) || height < 180 || height > 1080 || height % 2 !== 0) {
        throw plannerError('width and height must be even integers within bounds.', 'INVALID_DIMENSIONS', false);
    }
    if (!Number.isSafeInteger(fps) || fps < 15 || fps > 60) {
        throw plannerError('fps must be an integer in [15..60].', 'INVALID_FPS', false);
    }
    if (!SUPPORTED_CAPTURE_MODES.has(captureMode)) {
        throw plannerError(`Unsupported captureMode: ${captureMode}`, 'INVALID_CAPTURE_MODE', false);
    }
    if (!Number.isSafeInteger(captureFps) || captureFps < 5 || captureFps > 30) {
        throw plannerError('captureFps must be an integer in [5..30].', 'INVALID_CAPTURE_FPS', false);
    }
    if (!SUPPORTED_CULTURES.has(culture)) {
        throw plannerError(`Unsupported culture: ${culture}`, 'INVALID_CULTURE', false);
    }

    const requestedTargetDurationSeconds = roundWindowSeconds + finaleWindowSeconds;
    const totalTargetFrames = Math.max(fps, Math.round(requestedTargetDurationSeconds * fps));
    const exactTotalVideoDurationSeconds = totalTargetFrames / fps;
    const replaySpeed = historicalDurationSeconds / roundWindowSeconds;
    const frameCounts = allocateSegmentFrameCounts(totalTargetFrames, segmentDurationSeconds, fps);

    const segments = [];
    let cursorFrame = 0;
    for (let i = 0; i < frameCounts.length; i++) {
        const targetFrames = frameCounts[i];
        const startFrame = cursorFrame;
        const endFrame = cursorFrame + targetFrames;
        cursorFrame = endFrame;

        const videoStartSeconds = startFrame / fps;
        const videoEndSeconds = endFrame / fps;
        const videoDurationSeconds = targetFrames / fps;
        const historicalStartSeconds = Math.min(historicalDurationSeconds, videoStartSeconds * replaySpeed);
        const historicalEndSeconds = Math.min(historicalDurationSeconds, videoEndSeconds * replaySpeed);
        const phase = videoStartSeconds >= roundWindowSeconds
            ? 'finale'
            : videoEndSeconds <= roundWindowSeconds
                ? 'match'
                : 'transition';

        segments.push({
            index: i + 1,
            label: String(i + 1).padStart(2, '0'),
            totalSegments: frameCounts.length,
            phase,
            startFrame,
            endFrame,
            targetFrames,
            videoStartSeconds,
            videoEndSeconds,
            videoDurationSeconds,
            recordingDurationSeconds: videoDurationSeconds + tailPadSeconds,
            roundWindowSeconds,
            finaleWindowSeconds,
            historicalSpeed: replaySpeed,
            historicalStartSeconds,
            historicalEndSeconds,
            historicalDurationSeconds: Math.max(0, historicalEndSeconds - historicalStartSeconds),
            expectedCaptureFrames: Math.max(1, Math.round(videoDurationSeconds * captureFps)),
            isFinalSegment: i === frameCounts.length - 1
        });
    }

    if (maxSegments !== null && (!Number.isSafeInteger(maxSegments) || maxSegments < 1)) {
        throw plannerError('maxSegments must be a positive integer.', 'INVALID_MAX_SEGMENTS', false);
    }
    const selectedSegments = maxSegments !== null
        ? segments.slice(0, Math.min(maxSegments, segments.length))
        : segments;
    const selectedTargetFrames = selectedSegments.reduce((sum, seg) => sum + seg.targetFrames, 0);
    const selectedVideoDurationSeconds = selectedTargetFrames / fps;
    const isPartialValidationRun = selectedSegments.length < segments.length;

    const fingerprintPayload = {
        kind: 'candle-battle',
        matchId,
        historicalDurationSeconds: Number(historicalDurationSeconds.toFixed(6)),
        roundWindowSeconds: Number(roundWindowSeconds.toFixed(3)),
        finaleWindowSeconds: Number(finaleWindowSeconds.toFixed(3)),
        effectiveVideoDurationSeconds: Number(exactTotalVideoDurationSeconds.toFixed(6)),
        segmentDurationSeconds: Number(segmentDurationSeconds.toFixed(3)),
        replaySpeed: Number(replaySpeed.toFixed(9)),
        width,
        height,
        fps,
        captureMode,
        captureFps,
        culture,
        totalSegments: segments.length,
        selectedSegments: selectedSegments.length,
        boundaries: selectedSegments.map(seg => [seg.index, seg.startFrame, seg.endFrame])
    };
    const planFingerprint = createHash('sha256')
        .update(JSON.stringify(fingerprintPayload))
        .digest('hex')
        .slice(0, 16);

    return {
        schemaVersion: 2,
        kind: 'candle-battle',
        matchId,
        culture,
        width,
        height,
        fps,
        captureMode,
        captureFps,
        historyPoints,
        historicalDurationSeconds,
        roundWindowSeconds,
        finaleWindowSeconds,
        requestedTargetDurationSeconds,
        effectiveTargetDurationSeconds: exactTotalVideoDurationSeconds,
        segmentDurationSeconds,
        tailPadSeconds,
        replaySpeed,
        totalTargetFrames,
        totalSegments: segments.length,
        selectedSegmentCount: selectedSegments.length,
        selectedTargetFrames,
        selectedVideoDurationSeconds,
        isPartialValidationRun,
        segments,
        selectedSegments,
        planFingerprint
    };
}

export function packFrameBundle(header, jpegBuffers) {
    if (!header || typeof header !== 'object') {
        throw new Error('Frame bundle header object is required.');
    }
    if (!Array.isArray(jpegBuffers) || jpegBuffers.length < 1) {
        throw new Error('At least one frame buffer is required.');
    }
    const normalizedHeader = { ...header, version: 1, capturedFrames: jpegBuffers.length };
    const headerBytes = Buffer.from(JSON.stringify(normalizedHeader), 'utf8');
    let totalBytes = 8 + headerBytes.length;
    for (const frame of jpegBuffers) {
        if (!Buffer.isBuffer(frame) || frame.length < 1) {
            throw new Error('Every frame in a bundle must be a non-empty Buffer.');
        }
        totalBytes += 4 + frame.length;
    }
    if (totalBytes > MAX_FRAME_BUNDLE_BYTES) {
        throw new Error(`Frame bundle exceeds ${MAX_FRAME_BUNDLE_BYTES} byte ceiling.`);
    }

    const output = Buffer.allocUnsafe(totalBytes);
    output.write(CBFR_MAGIC, 0, 4, 'ascii');
    output.writeUInt32BE(headerBytes.length, 4);
    headerBytes.copy(output, 8);

    let offset = 8 + headerBytes.length;
    for (const frame of jpegBuffers) {
        output.writeUInt32BE(frame.length, offset);
        offset += 4;
        frame.copy(output, offset);
        offset += frame.length;
    }
    return output;
}

export function unpackFrameBundle(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
        throw new Error('Invalid frame bundle: buffer is too small.');
    }
    if (buffer.length > MAX_FRAME_BUNDLE_BYTES) {
        throw new Error(`Frame bundle exceeds ${MAX_FRAME_BUNDLE_BYTES} byte ceiling.`);
    }
    if (buffer.toString('ascii', 0, 4) !== CBFR_MAGIC) {
        throw new Error('Invalid frame bundle magic header.');
    }
    const headerLen = buffer.readUInt32BE(4);
    if (headerLen < 2 || 8 + headerLen > buffer.length) {
        throw new Error('Invalid frame bundle header length.');
    }
    const header = JSON.parse(buffer.subarray(8, 8 + headerLen).toString('utf8'));
    const expectedCount = Number(header?.capturedFrames);
    if (!Number.isSafeInteger(expectedCount) || expectedCount < 1) {
        throw new Error('Invalid frame bundle capturedFrames count.');
    }

    const frames = [];
    let offset = 8 + headerLen;
    for (let i = 0; i < expectedCount; i++) {
        if (offset + 4 > buffer.length) {
            throw new Error(`Truncated frame bundle length prefix at frame ${i}.`);
        }
        const frameLen = buffer.readUInt32BE(offset);
        offset += 4;
        if (frameLen < 1 || offset + frameLen > buffer.length) {
            throw new Error(`Truncated frame bundle payload at frame ${i}.`);
        }
        frames.push(buffer.subarray(offset, offset + frameLen));
        offset += frameLen;
    }
    if (offset !== buffer.length) {
        throw new Error(`Unexpected trailing bytes in frame bundle (${buffer.length - offset} bytes).`);
    }
    return { header, frames };
}
