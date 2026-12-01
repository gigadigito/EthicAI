export const VIDEO_FORMAT = 'arcade_turbo';
export const SUPPORTED_CULTURES = ['pt', 'en', 'es', 'fr', 'de', 'it', 'ja', 'zh', 'hi'];
export const DEFAULT_CAPTURE_FPS = 15;
export const DEFAULT_OUTPUT_FPS = 30;
export const DEFAULT_ROUND_WINDOW_SECONDS = 100;
export const DEFAULT_FINALE_WINDOW_SECONDS = 20;
export const DEFAULT_SEGMENT_DURATION_SECONDS = 10;
export const DEFAULT_WIDTH = 1280;
export const DEFAULT_HEIGHT = 720;
export const MIN_COVERAGE_RATIO = 0.75;
export const MIN_COVERED_ROUNDS = 12;
export const MIN_BATCHES_WITH_QUOTES = 20;

const ATBF_MAGIC = Buffer.from('ATBF', 'ascii');

export function normalizeCulture(culture) {
    const raw = String(culture ?? 'pt').trim().toLowerCase();
    const base = raw.split('-')[0];
    return SUPPORTED_CULTURES.includes(base) ? base : 'pt';
}

export function evaluateHistoricalCoverage(coverage, options = {}) {
    const allowSyntheticFixture = options.allowSyntheticFixture === true;
    const expectedOverride = options.expectedRounds != null ? Number(options.expectedRounds) : null;
    const reasons = [];

    if (!coverage || typeof coverage !== 'object') {
        return {
            valid: false,
            reasons: ['missing_coverage'],
            coverageRatio: 0,
            coveredRoundCount: 0,
            expectedRoundCount: expectedOverride ?? 0,
            batchesWithQuotes: 0,
            earlyCoveredRoundCount: 0,
            middleCoveredRoundCount: 0,
            lateCoveredRoundCount: 0,
            coveredThirds: 0,
            isSyntheticFixture: false,
        };
    }

    const isSyntheticFixture = coverage.isSyntheticFixture === true;
    if (coverage.available !== true) {
        reasons.push(coverage.unavailableReason || 'coverage_unavailable');
    }
    if (isSyntheticFixture && !allowSyntheticFixture) {
        reasons.push('synthetic_fixture_not_publishable');
    }

    const expectedRoundCount = Math.max(0, Number(coverage.expectedRoundCount ?? expectedOverride ?? 0) || 0);
    const coveredRoundCount = Math.max(0, Number(coverage.coveredRoundCount ?? 0) || 0);
    const coverageRatio = Number.isFinite(Number(coverage.coverageRatio))
        ? Number(coverage.coverageRatio)
        : (expectedRoundCount > 0 ? coveredRoundCount / expectedRoundCount : 0);
    const batchesWithQuotes = Math.max(0, Number(coverage.batchesWithQuotes ?? 0) || 0);

    if (batchesWithQuotes < MIN_BATCHES_WITH_QUOTES) {
        reasons.push('insufficient_quote_batches');
    }

    const minRequiredRounds = expectedRoundCount > 0
        ? Math.min(expectedRoundCount, Math.max(1, expectedRoundCount >= 15 ? MIN_COVERED_ROUNDS : Math.ceil(expectedRoundCount * MIN_COVERAGE_RATIO)))
        : MIN_COVERED_ROUNDS;

    if (coveredRoundCount < minRequiredRounds) {
        reasons.push('insufficient_covered_rounds');
    }
    if (coverageRatio < MIN_COVERAGE_RATIO) {
        reasons.push('insufficient_coverage_ratio');
    }

    const hasThirdMetrics = coverage.earlyCoveredRoundCount != null
        || coverage.middleCoveredRoundCount != null
        || coverage.lateCoveredRoundCount != null;
    const earlyCoveredRoundCount = hasThirdMetrics
        ? Math.max(0, Number(coverage.earlyCoveredRoundCount ?? 0) || 0)
        : (coverage.available === true && coveredRoundCount >= 3 ? Math.ceil(coveredRoundCount / 3) : 0);
    const middleCoveredRoundCount = hasThirdMetrics
        ? Math.max(0, Number(coverage.middleCoveredRoundCount ?? 0) || 0)
        : (coverage.available === true && coveredRoundCount >= 3 ? Math.floor(coveredRoundCount / 3) : 0);
    const lateCoveredRoundCount = hasThirdMetrics
        ? Math.max(0, Number(coverage.lateCoveredRoundCount ?? 0) || 0)
        : (coverage.available === true && coveredRoundCount >= 3 ? Math.max(0, coveredRoundCount - earlyCoveredRoundCount - middleCoveredRoundCount) : 0);
    const coveredThirds = (earlyCoveredRoundCount > 0 ? 1 : 0)
        + (middleCoveredRoundCount > 0 ? 1 : 0)
        + (lateCoveredRoundCount > 0 ? 1 : 0);

    if (hasThirdMetrics && expectedRoundCount >= 3 && coveredThirds < 3) {
        reasons.push('insufficient_timeline_distribution');
    }

    return {
        valid: reasons.length === 0,
        reasons: [...new Set(reasons)],
        coverageRatio: Number(coverageRatio.toFixed(4)),
        coveredRoundCount,
        expectedRoundCount,
        batchesWithQuotes,
        earlyCoveredRoundCount,
        middleCoveredRoundCount,
        lateCoveredRoundCount,
        coveredThirds,
        isSyntheticFixture,
    };
}

export function evaluateOfficialMatchConsistency({ official, renderedState, renderedRounds } = {}) {
    const reasons = [];
    if (!official || typeof official !== 'object') {
        return {
            valid: false,
            reasons: ['missing_official_match'],
            officialSummary: null,
            renderedSummary: null,
        };
    }

    const officialMatchId = Number(official.matchId ?? 0);
    const officialLeftSymbol = official.assetA?.symbol ?? official.leftSymbol ?? null;
    const officialRightSymbol = official.assetB?.symbol ?? official.rightSymbol ?? null;
    const officialScoreLeft = Number(official.scoreA ?? official.scoreLeft ?? 0);
    const officialScoreRight = Number(official.scoreB ?? official.scoreRight ?? 0);
    const officialRounds = Array.isArray(official.rounds) ? official.rounds : null;
    const expectedConfrontations = Number(
        official.expectedConfrontations
        ?? official.expectedRounds
        ?? officialRounds?.length
        ?? official.confrontationCount
        ?? 0,
    );
    const officialFinished = official.isFinished === true
        || official.finished === true
        || String(official.status ?? '').toLowerCase() === 'completed'
        || String(official.battleStatus ?? '').toLowerCase() === 'finished';

    if (!Number.isInteger(officialMatchId) || officialMatchId <= 0) {
        reasons.push('invalid_official_match_id');
    }
    if (!officialFinished) {
        reasons.push('official_match_not_finished');
    }
    if (!Number.isInteger(expectedConfrontations) || expectedConfrontations <= 0) {
        reasons.push('missing_expected_confrontations');
    }
    if (official.confrontationCount != null && Number(official.confrontationCount) !== expectedConfrontations) {
        reasons.push(`official_confrontation_count_mismatch:${official.confrontationCount}_vs_${expectedConfrontations}`);
    }
    if (officialRounds && expectedConfrontations > 0 && officialRounds.length !== expectedConfrontations) {
        reasons.push(`official_rounds_length_mismatch:${officialRounds.length}_vs_${expectedConfrontations}`);
    }

    const expectedWinnerSide = officialScoreLeft === officialScoreRight
        ? 'draw'
        : officialScoreLeft > officialScoreRight ? 'left' : 'right';
    const expectedWinnerSymbol = expectedWinnerSide === 'left'
        ? officialLeftSymbol
        : expectedWinnerSide === 'right'
        ? officialRightSymbol
        : null;
    if (official.winnerSymbol != null && expectedWinnerSymbol != null && official.winnerSymbol !== expectedWinnerSymbol) {
        reasons.push('official_winner_symbol_mismatch');
    }
    if (official.winnerSymbol != null && expectedWinnerSide === 'draw') {
        reasons.push('official_draw_winner_symbol_conflict');
    }

    if (!renderedState || typeof renderedState !== 'object') {
        reasons.push('missing_rendered_state');
    } else {
        if (Number(renderedState.matchId ?? 0) !== officialMatchId) {
            reasons.push('rendered_match_id_mismatch');
        }
        if (renderedState.isFinished !== true) {
            reasons.push('rendered_is_finished_false');
        }
        if (renderedState.completed !== true) {
            reasons.push('rendered_match_incomplete');
        }
        const historyPoints = Number(renderedState.historyPoints ?? renderedState.totalRounds ?? 0);
        const completedRounds = Number(renderedState.completedRounds ?? 0);
        if (historyPoints !== expectedConfrontations) {
            reasons.push(`rendered_history_points_mismatch:${historyPoints}_vs_${expectedConfrontations}`);
        }
        if (completedRounds !== expectedConfrontations) {
            reasons.push(`rendered_completed_rounds_mismatch:${completedRounds}_vs_${expectedConfrontations}`);
        }
        const score = renderedState.renderedScore ?? renderedState.logicalMatchState?.renderedScore;
        if (!score || Number(score.left) !== officialScoreLeft || Number(score.right) !== officialScoreRight) {
            reasons.push(`rendered_score_mismatch:${score?.left ?? '?'}-${score?.right ?? '?'}_vs_${officialScoreLeft}-${officialScoreRight}`);
        }
        if (renderedState.officialMatchValid === false) {
            reasons.push('engine_official_match_invalid');
        }
        const actualRounds = Array.isArray(renderedRounds)
            ? renderedRounds
            : Array.isArray(renderedState.logicalMatchState?.renderedRounds)
            ? renderedState.logicalMatchState.renderedRounds
            : null;
        if (officialRounds && actualRounds) {
            if (officialRounds.length !== actualRounds.length) {
                reasons.push(`rendered_rounds_length_mismatch:${actualRounds.length}_vs_${officialRounds.length}`);
            } else {
                for (let i = 0; i < officialRounds.length; i++) {
                    const o = officialRounds[i];
                    const r = actualRounds[i];
                    const oOpen = o?.left?.openTime ?? o?.openTime ?? null;
                    const rOpen = r?.left?.openTime ?? r?.openTime ?? null;
                    if ((o?.id && r?.id && o.id !== r.id)
                        || (oOpen != null && rOpen != null && Number(oOpen) !== Number(rOpen))
                        || (o?.winner !== r?.winner)) {
                        reasons.push(`round_mismatch:${i + 1}`);
                        if (reasons.length >= 8) break;
                    }
                }
            }
        }
    }

    return {
        valid: reasons.length === 0,
        reasons: [...new Set(reasons)],
        officialSummary: {
            matchId: officialMatchId,
            leftSymbol: officialLeftSymbol,
            rightSymbol: officialRightSymbol,
            expectedConfrontations,
            scoreLeft: officialScoreLeft,
            scoreRight: officialScoreRight,
            winnerSymbol: official.winnerSymbol ?? expectedWinnerSymbol,
        },
        renderedSummary: renderedState ? {
            matchId: renderedState.matchId ?? null,
            historyPoints: renderedState.historyPoints ?? null,
            completedRounds: renderedState.completedRounds ?? null,
            renderedScore: renderedState.renderedScore ?? renderedState.logicalMatchState?.renderedScore ?? null,
            officialMatchValid: renderedState.officialMatchValid ?? null,
        } : null,
    };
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

    const expectedRounds = Number(input.expectedRounds ?? historyPoints) || historyPoints;
    if (historyPoints !== expectedRounds) {
        throw new Error(`arcade_turbo_round_count_mismatch:${historyPoints}_expected_${expectedRounds}`);
    }

    const coverage = input.moneyFlowCoverage ?? null;
    if (!coverage || coverage.available !== true) {
        const reason = coverage?.unavailableReason ?? 'missing_coverage';
        throw new Error(`arcade_turbo_money_flow_unavailable:${reason}`);
    }
    if (coverage.isSyntheticFixture === true && input.allowSyntheticFixture !== true) {
        throw new Error('arcade_turbo_synthetic_fixture_not_publishable');
    }
    if (input.allowPartialCoverage !== true) {
        const coverageEval = evaluateHistoricalCoverage(coverage, {
            allowSyntheticFixture: input.allowSyntheticFixture === true,
            expectedRounds,
        });
        if (!coverageEval.valid) {
            throw new Error(`arcade_turbo_insufficient_coverage:${coverageEval.reasons.join(',')}`);
        }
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
