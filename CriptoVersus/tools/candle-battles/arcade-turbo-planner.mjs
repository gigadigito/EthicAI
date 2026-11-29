export const VIDEO_FORMAT = 'arcade_turbo';
export const SUPPORTED_CULTURES = ['pt', 'en', 'es', 'fr', 'de', 'it', 'ja', 'zh', 'hi'];
export const DEFAULT_CAPTURE_FPS = 15;
export const DEFAULT_OUTPUT_FPS = 30;
export const DEFAULT_ROUND_WINDOW_SECONDS = 100;
export const DEFAULT_FINALE_WINDOW_SECONDS = 20;
export const DEFAULT_SEGMENT_DURATION_SECONDS = 10;
export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;

const ATBF_MAGIC = Buffer.from('ATBF', 'ascii');

export function normalizeCulture(culture) {
    const raw = String(culture ?? 'pt').trim().toLowerCase();
    const base = raw.split('-')[0];
    return SUPPORTED_CULTURES.includes(base) ? base : 'pt';
}

export function buildArcadeTurboPlan(input = {}) {
    const matchId = Number(input.matchId);
    if (!Number.isInteger(matchId) || matchId <= 0) {
        throw new Error('arcade_turbo_invalid_match_id');
    }
    if (input.isFinished !== true) {
        throw new Error('arcade_turbo_match_not_finished');
    }

    const historyPoints = Number(input.historyPoints ?? input.rounds?.length ?? 0);
    if (!Number.isInteger(historyPoints) || historyPoints < 1) {
        throw new Error('arcade_turbo_missing_rounds');
    }

    const expectedRounds = Math.max(historyPoints, Number(input.expectedRounds ?? historyPoints) || historyPoints);
    const coverage = input.moneyFlowCoverage ?? null;
    if (!coverage || coverage.available !== true) {
        const reason = coverage?.unavailableReason ?? 'missing_coverage';
        throw new Error(`arcade_turbo_money_flow_unavailable:${reason}`);
    }
    if (coverage.isSyntheticFixture === true && input.allowSyntheticFixture !== true) {
        throw new Error('arcade_turbo_synthetic_fixture_not_publishable');
    }

    const captureFps = Math.max(10, Math.min(30, Number(input.captureFps ?? DEFAULT_CAPTURE_FPS)));
    const outputFps = Math.max(captureFps, Math.min(60, Number(input.outputFps ?? DEFAULT_OUTPUT_FPS)));
    const roundWindowSeconds = Math.max(20, Number(input.roundWindowSeconds ?? DEFAULT_ROUND_WINDOW_SECONDS));
    const finaleWindowSeconds = Math.max(8, Number(input.finaleWindowSeconds ?? DEFAULT_FINALE_WINDOW_SECONDS));
    const totalDurationSeconds = roundWindowSeconds + finaleWindowSeconds;
    const segmentDurationSeconds = Math.max(5, Number(input.segmentDurationSeconds ?? DEFAULT_SEGMENT_DURATION_SECONDS));
    const width = Number(input.width ?? DEFAULT_WIDTH);
    const height = Number(input.height ?? DEFAULT_HEIGHT);
    const historicalDurationSeconds = Math.max(300, Number(input.durationSeconds ?? historyPoints * 300));
    const culture = normalizeCulture(input.culture);

    const segments = [];
    const totalSegments = Math.ceil(totalDurationSeconds / segmentDurationSeconds);
    for (let index = 0; index < totalSegments; index++) {
        const startSeconds = Number((index * segmentDurationSeconds).toFixed(4));
        const endSeconds = Number(Math.min(totalDurationSeconds, (index + 1) * segmentDurationSeconds).toFixed(4));
        const spanSeconds = Number((endSeconds - startSeconds).toFixed(4));
        const captureFrameCount = Math.max(1, Math.round(spanSeconds * captureFps));
        const captureTimestamps = [];
        for (let f = 0; f < captureFrameCount; f++) {
            const t = Number((startSeconds + f / captureFps).toFixed(6));
            captureTimestamps.push(Math.min(endSeconds, t));
        }

        segments.push({
            index,
            startSeconds,
            endSeconds,
            videoStartSeconds: startSeconds,
            videoEndSeconds: endSeconds,
            roundWindowSeconds,
            finaleWindowSeconds,
            captureFps,
            captureFrameCount,
            captureTimestamps,
        });
    }

    return {
        videoFormat: VIDEO_FORMAT,
        matchId,
        culture,
        width,
        height,
        captureFps,
        outputFps,
        roundWindowSeconds,
        finaleWindowSeconds,
        totalDurationSeconds,
        segmentDurationSeconds,
        expectedOutputFrames: Math.round(totalDurationSeconds * outputFps),
        historyPoints,
        expectedRounds,
        historicalDurationSeconds,
        historicalSpeed: Number((historicalDurationSeconds / roundWindowSeconds).toFixed(4)),
        moneyFlowCoverage: coverage,
        segments,
    };
}

export function packArcadeTurboFrameBundle(metadata, frames) {
    if (!Array.isArray(frames) || frames.length === 0) {
        throw new Error('arcade_turbo_empty_frame_bundle');
    }
    const headerJson = Buffer.from(JSON.stringify(metadata ?? {}), 'utf8');
    const chunks = [ATBF_MAGIC, Buffer.allocUnsafe(8)];
    chunks[1].writeUInt32BE(headerJson.length, 0);
    chunks[1].writeUInt32BE(frames.length, 4);
    chunks.push(headerJson);

    for (const rawFrame of frames) {
        const buf = Buffer.isBuffer(rawFrame) ? rawFrame : Buffer.from(rawFrame);
        const lenBuf = Buffer.allocUnsafe(4);
        lenBuf.writeUInt32BE(buf.length, 0);
        chunks.push(lenBuf, buf);
    }

    return Buffer.concat(chunks);
}

export function unpackArcadeTurboFrameBundle(buffer) {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    if (buf.length < 12 || !buf.subarray(0, 4).equals(ATBF_MAGIC)) {
        throw new Error('arcade_turbo_invalid_bundle_header');
    }
    const headerLength = buf.readUInt32BE(4);
    const frameCount = buf.readUInt32BE(8);
    let offset = 12;
    if (offset + headerLength > buf.length) {
        throw new Error('arcade_turbo_truncated_bundle_metadata');
    }
    const metadata = JSON.parse(buf.subarray(offset, offset + headerLength).toString('utf8'));
    offset += headerLength;

    const frames = [];
    for (let i = 0; i < frameCount; i++) {
        if (offset + 4 > buf.length) {
            throw new Error(`arcade_turbo_truncated_frame_length:${i}`);
        }
        const frameLength = buf.readUInt32BE(offset);
        offset += 4;
        if (offset + frameLength > buf.length) {
            throw new Error(`arcade_turbo_truncated_frame_bytes:${i}`);
        }
        frames.push(buf.subarray(offset, offset + frameLength));
        offset += frameLength;
    }

    return { metadata, frames };
}
