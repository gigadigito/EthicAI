#!/usr/bin/env node
import fs from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import {
    buildArcadeTurboPlan,
    evaluateHistoricalCoverage,
    evaluateOfficialMatchConsistency,
} from './arcade-turbo-planner.mjs';
import { runArcadeTurboSegmentInPage } from './arcade-turbo-browserless-function.mjs';
import {
    concatenateSilentSegments,
    encodeFramesToMp4Segment,
    evaluatePublicationGates,
    validateCollectorCompletion,
    validateVideoStream,
} from './capture-candle-battle-arcade-turbo.mjs';
import {
    muxArcadeTurboVideoWithAudio,
    renderArcadeTurboAudioTrack,
    validateArcadeTurboAudio,
} from './arcade-turbo-audio-engine.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '../..');
const wwwroot = path.join(webRoot, 'wwwroot');
const repoRoot = path.resolve(webRoot, '..');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
};

function startStaticServer(rootDir, hostHtml) {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
            if (urlPath === '/__arcade-turbo-host.html') {
                res.statusCode = 200;
                res.setHeader('Content-Type', 'text/html; charset=utf-8');
                res.end(hostHtml);
                return;
            }
            const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
            const filePath = path.join(rootDir, safeRel);
            if (!filePath.startsWith(rootDir) || !existsSync(filePath)) {
                console.warn('[static-404]', urlPath);
                res.statusCode = 404;
                res.end('Not found');
                return;
            }
            const ext = path.extname(filePath).toLowerCase();
            res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
            createReadStream(filePath).pipe(res);
        });
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
        });
    });
}

function buildHomologationFixture({ matchId = 9946908, leftSymbol = 'SOLUSDT', rightSymbol = 'LTCUSDT', roundCount = 17 }) {
    const period = 300_000;
    const start = Date.UTC(2026, 10, 28, 15, 0, 0);
    const rounds = [];
    let scoreLeft = 0;
    let scoreRight = 0;

    for (let i = 0; i < roundCount; i++) {
        const open = start + i * period;
        const close = open + period;
        const winner = i % 6 === 5 ? 'draw' : (i < 5 || (i >= 9 && i % 2 === 1)) ? 'left' : 'right';
        if (winner === 'left') scoreLeft++;
        if (winner === 'right') scoreRight++;

        const lBull = winner === 'left';
        const rBull = winner === 'right';
        rounds.push({
            id: `${matchId}:${open}`,
            matchId,
            winner,
            ruleVersion: 'candle-battles-v1',
            leftStrength: lBull ? 78 : 41,
            rightStrength: rBull ? 76 : 43,
            confirmedAtTime: close,
            left: {
                symbol: leftSymbol,
                openTime: open,
                closeTime: close,
                updatedAt: close,
                open: 185,
                high: lBull ? 191 : 187,
                low: lBull ? 184 : 179,
                close: lBull ? 189.4 : 181.2,
                volume: 42000 + i * 1900,
                confirmed: true,
                strength: lBull ? 78 : 41,
            },
            right: {
                symbol: rightSymbol,
                openTime: open,
                closeTime: close,
                updatedAt: close,
                open: 92,
                high: rBull ? 95.5 : 93,
                low: rBull ? 91.5 : 88.4,
                close: rBull ? 94.8 : 89.1,
                volume: 38000 + i * 1650,
                confirmed: true,
                strength: rBull ? 76 : 43,
            },
        });
    }

    const end = start + roundCount * period;
    const feed = {
        matchId,
        leftSymbol,
        rightSymbol,
        left: rounds[roundCount - 1].left,
        right: rounds[roundCount - 1].right,
        rounds,
        status: 'finished',
        finished: true,
        matchStartTime: start,
        matchEndTime: end,
        expectedRounds: roundCount,
        serverTime: end + 2000,
        scoreLeft,
        scoreRight,
    };

    const batches = [];
    let seq = 1;
    let buyL = 0, sellL = 0, buyR = 0, sellR = 0;
    for (let i = 0; i < roundCount; i++) {
        const open = start + i * period;
        for (const side of ['left', 'right']) {
            const symbol = side === 'left' ? leftSymbol : rightSymbol;
            for (const slot of [0, 1, 2, 3]) {
                const eventUtc = new Date(open + 18_000 + slot * 68_000).toISOString();
                const positive = (i + slot + (side === 'right' ? 1 : 0)) % 2 === 0;
                const surge = ((i + slot) % 5 === 0);
                const bigQ = surge ? 58000 : 18500;
                const smallQ = 3800;
                const buyQ = positive ? bigQ : smallQ;
                const sellQ = positive ? smallQ : bigQ;
                if (side === 'left') { buyL += buyQ; sellL += sellQ; }
                else { buyR += buyQ; sellR += sellQ; }
                batches.push({
                    id: seq,
                    matchId,
                    side,
                    symbol,
                    sourceId: `homologation-synthetic-${side}`,
                    sequence: seq++,
                    windowStartUtc: eventUtc,
                    windowEndUtc: eventUtc,
                    eventTimeUtc: eventUtc,
                    tradeCount: surge ? 52 : 20,
                    takerBuyQuote: String(buyQ),
                    takerSellQuote: String(sellQ),
                    netQuote: String(buyQ - sellQ),
                    totalBaseQuantity: '120',
                    takerBuyBaseQuantity: positive ? '95' : '25',
                    takerSellBaseQuantity: positive ? '25' : '95',
                    firstPrice: side === 'left' ? '185' : '92',
                    lastPrice: positive ? (side === 'left' ? '188' : '94') : (side === 'left' ? '182' : '90'),
                    highPrice: side === 'left' ? '190' : '95',
                    lowPrice: side === 'left' ? '181' : '89',
                    isPartial: false,
                });
            }
        }
    }

    const moneyFlowHistory = {
        matchId,
        leftSymbol,
        rightSymbol,
        matchStartTimeUtc: new Date(start).toISOString(),
        matchEndTimeUtc: new Date(end).toISOString(),
        bucketMs: 1000,
        coverage: {
            available: true,
            unavailableReason: null,
            isSyntheticFixture: true,
            totalBatches: batches.length,
            batchesWithQuotes: batches.length,
            legacyBatchesWithoutQuotes: 0,
            leftBatches: batches.length / 2,
            rightBatches: batches.length / 2,
            buyBatches: batches.length,
            sellBatches: batches.length,
            partialBatches: 0,
            totalTakerBuyQuoteLeft: buyL,
            totalTakerSellQuoteLeft: sellL,
            totalTakerBuyQuoteRight: buyR,
            totalTakerSellQuoteRight: sellR,
            coveredRoundCount: roundCount,
            expectedRoundCount: roundCount,
            coverageRatio: 1,
            bucketMs: 1000,
        },
        batches,
    };

    return { feed, moneyFlowHistory };
}

function parseCliArgs(argv) {
    const out = {
        snapshotPath: '',
        outputDir: '',
        culture: 'pt',
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--real-match-snapshot' && argv[i + 1]) out.snapshotPath = argv[++i];
        else if (arg === '--output' && argv[i + 1]) out.outputDir = argv[++i];
        else if (arg === '--culture' && argv[i + 1]) out.culture = argv[++i];
    }
    return out;
}

function buildOfficialMatchFromFeed(feed, detail = null) {
    const rounds = Array.isArray(detail?.rounds) && detail.rounds.length > 0 ? detail.rounds : feed.rounds;
    const scoreLeft = Number(detail?.scoreA ?? feed.scoreLeft ?? 0);
    const scoreRight = Number(detail?.scoreB ?? feed.scoreRight ?? 0);
    const leftSymbol = detail?.assetA?.symbol ?? feed.leftSymbol;
    const rightSymbol = detail?.assetB?.symbol ?? feed.rightSymbol;
    const expectedConfrontations = Number(detail?.expectedConfrontations ?? feed.expectedRounds ?? rounds.length);
    const winnerSymbol = detail?.winnerSymbol
        ?? (scoreLeft === scoreRight ? null : scoreLeft > scoreRight ? leftSymbol : rightSymbol);
    return {
        matchId: feed.matchId,
        status: detail?.status ?? 'Completed',
        battleStatus: detail?.battleStatus ?? 'finished',
        leftSymbol,
        rightSymbol,
        scoreLeft,
        scoreRight,
        scoreA: scoreLeft,
        scoreB: scoreRight,
        winnerSymbol,
        confrontationCount: Number(detail?.confrontationCount ?? rounds.length),
        expectedConfrontations,
        isFinished: true,
        rounds: rounds.map((r) => ({
            id: r.id,
            openTime: r.left.openTime,
            closeTime: r.left.closeTime,
            winner: r.winner,
        })),
    };
}

function snapshotToPayload(rawSnapshot) {
    if (rawSnapshot.detail && rawSnapshot.moneyFlowHistory) {
        const detail = rawSnapshot.detail;
        const startMs = Date.parse(detail.startTimeUtc);
        const endMs = Date.parse(detail.endTimeUtc);
        const rounds = Array.isArray(detail.rounds) ? detail.rounds : [];
        const feed = {
            matchId: detail.matchId,
            leftSymbol: detail.assetA.symbol,
            rightSymbol: detail.assetB.symbol,
            left: rounds[rounds.length - 1]?.left ?? null,
            right: rounds[rounds.length - 1]?.right ?? null,
            rounds,
            status: 'finished',
            finished: true,
            matchStartTime: startMs,
            matchEndTime: endMs,
            expectedRounds: detail.expectedConfrontations,
            serverTime: endMs + 5000,
            scoreLeft: detail.scoreA,
            scoreRight: detail.scoreB,
        };
        return {
            feed,
            officialMatch: buildOfficialMatchFromFeed(feed, detail),
            officialDetail: detail,
            moneyFlowHistory: rawSnapshot.moneyFlowHistory,
            localLogos: rawSnapshot.localLogos ?? null,
            isSyntheticFixture: rawSnapshot.moneyFlowHistory?.coverage?.isSyntheticFixture === true,
        };
    }

    const officialMatch = rawSnapshot.officialMatch ?? buildOfficialMatchFromFeed(rawSnapshot.feed);
    return {
        feed: rawSnapshot.feed,
        officialMatch,
        officialDetail: rawSnapshot.officialDetail ?? {
            matchId: rawSnapshot.feed.matchId,
            isFinished: rawSnapshot.feed.finished === true && rawSnapshot.feed.status === 'finished',
            assetA: { symbol: rawSnapshot.feed.leftSymbol },
            assetB: { symbol: rawSnapshot.feed.rightSymbol },
            scoreA: rawSnapshot.feed.scoreLeft,
            scoreB: rawSnapshot.feed.scoreRight,
            winnerSymbol: officialMatch.winnerSymbol,
            confrontationCount: rawSnapshot.feed.rounds.length,
            expectedConfrontations: rawSnapshot.feed.expectedRounds ?? rawSnapshot.feed.rounds.length,
            rounds: rawSnapshot.feed.rounds,
        },
        moneyFlowHistory: rawSnapshot.moneyFlowHistory,
        localLogos: rawSnapshot.localLogos ?? null,
        isSyntheticFixture: rawSnapshot.moneyFlowHistory?.coverage?.isSyntheticFixture === true,
    };
}

async function main() {
    const cli = parseCliArgs(process.argv.slice(2));
    let payload;
    let isRealSnapshot = false;
    if (cli.snapshotPath) {
        isRealSnapshot = true;
        const resolved = path.isAbsolute(cli.snapshotPath) ? cli.snapshotPath : path.resolve(repoRoot, cli.snapshotPath);
        const rawSnapshot = JSON.parse(await fs.readFile(resolved, 'utf8'));
        payload = snapshotToPayload(rawSnapshot);
    } else {
        const syn = buildHomologationFixture({ roundCount: 17 });
        payload = snapshotToPayload(syn);
        payload.isSyntheticFixture = true;
    }

    const matchId = payload.feed.matchId;
    const defaultOut = isRealSnapshot
        ? path.join(repoRoot, `tmp/arcade-turbo-real-audit/match-${matchId}`)
        : path.join(repoRoot, 'tmp/arcade-turbo-homologation');
    const outRoot = cli.outputDir
        ? (path.isAbsolute(cli.outputDir) ? cli.outputDir : path.resolve(repoRoot, cli.outputDir))
        : defaultOut;
    const workDir = path.join(outRoot, 'work');
    const auditDir = path.join(outRoot, 'audit');
    await fs.rm(outRoot, { recursive: true, force: true });
    await fs.mkdir(workDir, { recursive: true });
    await fs.mkdir(auditDir, { recursive: true });

    const leftSym = payload.feed.leftSymbol.replace(/USDT$/i, '');
    const rightSym = payload.feed.rightSymbol.replace(/USDT$/i, '');
    const expectedRounds = payload.officialMatch.expectedConfrontations;
    const assetPanelHtml = (side, symShort) => `
      <section class="candle-battles__asset candle-battles__asset--${side}">
        <div class="candle-battles__asset-heading">
          <img data-cb="${side}Logo" alt="" />
          <span class="candle-battles__logo-fallback" data-cb="${side}LogoFallback" hidden>${symShort.slice(0, 3)}</span>
          <div>
            <h2 data-cb="${side}Asset">${symShort}</h2>
            <strong data-cb="${side}Price">—</strong>
            <em data-cb="${side}Change">—</em>
          </div>
        </div>
        <div class="candle-battles__metrics">
          <div><small>FORÇA</small><strong data-cb="${side}Strength">—</strong></div>
          <div><small>VOLUME</small><strong data-cb="${side}Volume">—</strong></div>
          <div><small>5M</small><strong data-cb="${side}Delta">—</strong></div>
        </div>
      </section>`;

    const hostHtml = `<!doctype html>
<html lang="${cli.culture}"><head><meta charset="utf-8"><meta name="viewport" content="width=1280,initial-scale=1">
<link rel="stylesheet" href="/css/candle-battles-dialogue.css">
<link rel="stylesheet" href="/css/candle-battles-arcade-turbo.css">
<title>Arcade Turbo Homologation Host</title></head>
<body style="margin:0;background:#06101c;overflow:hidden;">
<main class="candle-arcade-turbo-capture" data-candle-arcade-turbo-capture="true" data-video-format="arcade_turbo">
  <section class="candle-battles candle-battles--arcade-turbo" data-arcade-turbo="true" data-video-format="arcade_turbo">
    <div class="candle-battles__dashboard" data-cb-shell>
      <div class="candle-battles__top">
        ${assetPanelHtml('left', leftSym)}
        <section class="candle-battles__countdown">
          <h2>CANDLES 5M</h2>
          <div class="candle-battles__clock" data-cb="countdown">--:--</div>
          <p data-cb="countdownCaption">FECHAMENTO DO CANDLE</p>
          <div class="candle-battles__progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-cb="progress"><i></i></div>
          <small data-cb="countdownNote">EM FORMAÇÃO</small>
        </section>
        ${assetPanelHtml('right', rightSym)}
      </div>
      <div class="candle-battles__score-row">
        <div class="candle-battles__match-clock"><small>TEMPO DE PARTIDA</small><strong data-cb="matchTime">--:-- / 85:00</strong></div>
        <div class="candle-battles__scoreboard"><div><span data-cb="leftSymbol">${leftSym}</span><strong data-cb="leftScore">0</strong><b>VS</b><strong data-cb="rightScore">0</strong><span data-cb="rightSymbol">${rightSym}</span></div><small data-cb="round">RODADA — / ${expectedRounds}</small></div>
        <div class="candle-battles__mode" data-cb="mode">● ARCADE TURBO</div>
      </div>
    </div>
    <div id="arena" class="candle-battles__canvas">
      <div class="candle-battles__bubble" data-cb-bubble hidden><span data-cb-bubble-text></span></div>
      <div class="candle-battles__arena-status" data-cb="battleStatus"></div>
      <div class="candle-battles__force candle-battles__force--left"><small>FORÇA</small><strong data-cb="leftArenaStrength">—</strong><div><i data-cb="leftForceFill"></i></div></div>
      <div class="candle-battles__force candle-battles__force--right"><small>FORÇA</small><strong data-cb="rightArenaStrength">—</strong><div><i data-cb="rightForceFill"></i></div></div>
      <div class="candle-battles__final" data-cb="finalPanel" hidden><div><small>PARTIDA FINALIZADA</small><h2 data-cb="champion">—</h2><strong data-cb="finalScore">—</strong><p data-cb="finalDetails"></p></div></div>
    </div>
    <div class="candle-battles__bottom" data-cb-shell-bottom>
      <section class="candle-battles__card candle-battles__recent"><h2>ÚLTIMAS BATALHAS</h2><div data-cb="history"></div></section>
      <section class="candle-battles__card candle-battles__territory">
        <h2>CONTROLE DE TERRITÓRIO <small data-cb="territoryCount">0 / ${expectedRounds}</small></h2>
        <div class="candle-battles__tiles" data-cb="territory"></div>
        <div class="candle-battles__territory-summary">
          <span class="candle-battles__territory-team candle-battles__territory-team--left" data-cb="territoryLeftSymbol">${leftSym}</span>
          <strong data-cb="territoryPercent">0.0% / 0.0%</strong>
          <span class="candle-battles__territory-team candle-battles__territory-team--right" data-cb="territoryRightSymbol">${rightSym}</span>
        </div>
        <div class="candle-battles__domain" data-cb="domainBar"><i data-cb="domainFill"></i></div>
      </section>
      <section class="candle-battles__card candle-battles__info">
        <h2>INFORMAÇÕES</h2>
        <dl>
          <div><dt>CANDLE</dt><dd data-cb="candleState">—</dd></div>
          <div><dt>TEMPO</dt><dd data-cb="infoMatchTime">—</dd></div>
          <div><dt>RODADA</dt><dd data-cb="infoRound">—</dd></div>
          <div><dt>PLACAR</dt><dd data-cb="infoScore">—</dd></div>
          <div><dt>STATUS</dt><dd data-cb="infoStatus">—</dd></div>
        </dl>
      </section>
    </div>
  </section>
</main></body></html>`;

    const { server, baseUrl } = await startStaticServer(wwwroot, hostHtml);
    const browser = await chromium.launch({ channel: 'msedge', headless: true });

    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        page.on('pageerror', (err) => console.error('[pageerror]', err.message));
        page.on('console', (msg) => {
            if (msg.type() === 'error') console.error('[console.error]', msg.text());
        });

        await page.goto(`${baseUrl}/__arcade-turbo-host.html`, { waitUntil: 'load' });
        await page.evaluate(async ({ feed, officialMatch, moneyFlowHistory, providedLogos, culture }) => {
            const mod = await import('/js/dist/candle-battles/game.20261214a.js');
            const mkSvg = (bg, label) => 'data:image/svg+xml;base64,' + btoa(
                `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="${bg}"/><text x="32" y="39" font-size="18" font-family="sans-serif" font-weight="bold" fill="#06101c" text-anchor="middle">${label.slice(0, 5)}</text></svg>`
            );
            const leftShort = feed.leftSymbol.replace(/USDT$/i, '');
            const rightShort = feed.rightSymbol.replace(/USDT$/i, '');
            const logos = {
                [feed.leftSymbol]: providedLogos?.[feed.leftSymbol] ?? mkSvg('#b8ff00', leftShort),
                [feed.rightSymbol]: providedLogos?.[feed.rightSymbol] ?? mkSvg('#31d3d0', rightShort),
            };
            window.engine = await mod.create(document.querySelector('#arena'), {
                mode: 'live',
                matchId: feed.matchId,
                culture,
                reducedMotion: false,
                autoplay: false,
                arcadeTurboCapture: true,
                localLogos: logos,
                labels: {
                    arcade: 'Arcade', forming: 'EM FORMAÇÃO', waiting: 'AGUARDANDO', finished: 'FINALIZADA',
                    matchTime: 'TEMPO DE PARTIDA', nextBattle: 'CANDLES 5M', candleClose: 'FECHAMENTO DO CANDLE',
                    round: 'RODADA', fight: 'EMBATE!', wins: 'VENCEU', matchFinished: 'PARTIDA FINALIZADA',
                    finalScore: 'PLACAR FINAL', draw: 'EMPATE', strength: 'FORÇA', nextStrength: 'PRÓXIMA',
                    champion: 'CAMPEÃO', territory: 'CONTROLE DE TERRITÓRIO', crushing: 'DOMÍNIO TOTAL',
                    combo: 'COMBO!', incomplete: 'RESULTADO INCOMPLETO', awaitingClose: 'AGUARDANDO FECHAMENTO',
                },
            });
            window.engine.receiveOfficialMatch(officialMatch);
            window.engine.receive(feed, true);
            window.engine.receiveMoneyFlowHistory(moneyFlowHistory);
        }, {
            feed: payload.feed,
            officialMatch: payload.officialMatch,
            moneyFlowHistory: payload.moneyFlowHistory,
            providedLogos: payload.localLogos,
            culture: cli.culture,
        });

        const allowSynthetic = !isRealSnapshot || payload.isSyntheticFixture;
        const plan = buildArcadeTurboPlan({
            matchId: payload.feed.matchId,
            culture: cli.culture,
            isFinished: true,
            historyPoints: payload.officialMatch.rounds.length,
            expectedRounds: payload.officialMatch.expectedConfrontations,
            durationSeconds: payload.officialMatch.rounds.length * 300,
            moneyFlowCoverage: payload.moneyFlowHistory.coverage,
            allowSyntheticFixture: allowSynthetic,
        });

        const segmentPaths = [];
        const audioEventsById = new Map();
        let latestMoneyFlowMetrics = null;
        let latestAudioAudit = null;
        let latestFinalState = null;

        for (const segment of plan.segments) {
            const result = await runArcadeTurboSegmentInPage({
                page,
                prepareNavigation: false,
                segment,
                allowSyntheticFixture: allowSynthetic,
                imageFormat: 'jpeg',
            });

            const segFrameDir = path.join(workDir, `seg-${String(segment.index).padStart(2, '0')}-frames`);
            const segMp4Path = path.join(workDir, `seg-${String(segment.index).padStart(2, '0')}.mp4`);
            await encodeFramesToMp4Segment({
                frames: result.frames,
                frameDir: segFrameDir,
                segmentMp4Path: segMp4Path,
                captureFps: plan.captureFps,
                outputFps: plan.outputFps,
                imageFormat: 'jpeg',
            });
            await fs.rm(segFrameDir, { recursive: true, force: true });
            segmentPaths.push(segMp4Path);

            for (const ev of result.metadata?.audioTimeline?.events ?? []) {
                if (ev?.id && !audioEventsById.has(ev.id)) {
                    audioEventsById.set(ev.id, ev);
                }
            }
            latestMoneyFlowMetrics = result.metadata?.moneyFlowMetrics ?? latestMoneyFlowMetrics;
            latestAudioAudit = result.metadata?.fullAudioAudit ?? latestAudioAudit;
            latestFinalState = result.metadata?.final ?? result.metadata?.lastState ?? latestFinalState;
            console.log(`Captured homologation segment ${segment.index + 1}/${plan.segments.length} (${result.frames.length} frames)`);
        }

        const silentVideoPath = path.join(workDir, 'video-silent.mp4');
        await concatenateSilentSegments({
            segmentPaths,
            listPath: path.join(workDir, 'segments.txt'),
            outputVideoPath: silentVideoPath,
        });

        const mergedAudioEvents = [...audioEventsById.values()];
        const audioOutPath = path.join(workDir, 'audio-master.m4a');
        const audioRender = await renderArcadeTurboAudioTrack({
            events: mergedAudioEvents,
            workDir: path.join(workDir, 'audio-work'),
            outputAudioPath: audioOutPath,
            totalDurationSeconds: plan.totalDurationSeconds,
            roundWindowSeconds: plan.roundWindowSeconds,
        });

        const finalMp4Path = path.join(
            outRoot,
            isRealSnapshot
                ? `candle-battle-arcade-turbo-${matchId}-${cli.culture}.mp4`
                : 'candle-battle-arcade-turbo-homologation.mp4',
        );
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
            moneyFlowMetrics: latestMoneyFlowMetrics,
            allowSynthetic,
            requireCollectors: true,
            strictThirds: true,
        });
        const audioAuditForCheck = latestAudioAudit ?? audioRender.stats;
        const audioCheck = await validateArcadeTurboAudio({
            mp4Path: finalMp4Path,
            timelineAudit: audioAuditForCheck,
            expectedDurationSeconds: plan.totalDurationSeconds,
            requireCollectors: true,
        });
        const historicalCoverageCheck = evaluateHistoricalCoverage(payload.moneyFlowHistory.coverage, {
            allowSyntheticFixture: allowSynthetic,
            expectedRounds: payload.officialMatch.expectedConfrontations,
        });
        const officialMatchCheck = evaluateOfficialMatchConsistency({
            official: payload.officialDetail,
            renderedState: latestFinalState,
            renderedRounds: latestFinalState?.logicalMatchState?.renderedRounds,
        });
        const publicationGates = evaluatePublicationGates({
            captureValid: Boolean(videoCheck),
            audioValid: audioCheck?.valid,
            collectorsValid: collectorCheck?.valid,
            historicalCoverageCheck,
            officialMatchCheck,
            isSyntheticFixture: payload.isSyntheticFixture,
        });

        // Extract keyframes across start, early combat, angel, demon, mid, late, KO, final + waveform
        const angelEv = mergedAudioEvents.find((e) => e.type === 'angel_grab' || e.type === 'angel_enter');
        const demonEv = mergedAudioEvents.find((e) => e.type === 'demon_grab' || e.type === 'demon_emerge');
        const earlyHitEv = mergedAudioEvents.find((e) => e.layer === 'combat' && e.type === 'combat_punch' && e.videoTimeSeconds < 20);
        const keyframes = [
            { name: 'keyframe-01-start-02s.png', t: 2.0 },
            { name: 'keyframe-02-combat-early.png', t: Math.max(2.5, Number((earlyHitEv?.videoTimeSeconds ?? 3.8).toFixed(2))) },
            { name: 'keyframe-03-angel.png', t: Math.max(1.0, Number((angelEv?.videoTimeSeconds ?? 12.0).toFixed(2))) },
            { name: 'keyframe-04-demon.png', t: Math.max(1.0, Number((demonEv?.videoTimeSeconds ?? 18.0).toFixed(2))) },
            { name: 'keyframe-05-midbattle-50s.png', t: 50.0 },
            { name: 'keyframe-06-late-85s.png', t: 85.0 },
            { name: 'keyframe-07-ko-107s.png', t: 107.0 },
            { name: 'keyframe-08-final-117s.png', t: 117.0 },
        ];
        for (const kf of keyframes) {
            await execFileAsync('ffmpeg', [
                '-y', '-hide_banner',
                '-ss', String(kf.t),
                '-i', finalMp4Path,
                '-frames:v', '1',
                path.join(auditDir, kf.name),
            ]);
        }

        const waveformPath = path.join(auditDir, 'audio-waveform.png');
        await execFileAsync('ffmpeg', [
            '-y', '-hide_banner',
            '-i', finalMp4Path,
            '-filter_complex', 'showwavespic=s=1280x360:split_channels=1:colors=lime|cyan',
            '-frames:v', '1',
            waveformPath,
        ]);

        const report = {
            homologationOnly: !isRealSnapshot,
            isRealSnapshot,
            isSyntheticFixture: payload.isSyntheticFixture,
            matchId,
            mp4Path: finalMp4Path,
            keyframes: keyframes.map((k) => ({ ...k, path: path.join(auditDir, k.name) })),
            waveformPath,
            publicationGates,
            videoCheck,
            audioCheck,
            collectorCheck,
            historicalCoverageCheck,
            officialMatchCheck,
            renderedFinalState: latestFinalState,
            moneyFlowMetrics: latestMoneyFlowMetrics,
            audioAudit: audioAuditForCheck,
            audioSchedulerStats: audioRender.stats,
        };
        const reportPath = path.join(outRoot, 'report.json');
        await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
        console.log(`CV_FORMAT=arcade_turbo`);
        console.log(`CV_MATCH_ID=${matchId}`);
        console.log(`CV_CAPTURE_VALID=${publicationGates.captureValid ? 1 : 0}`);
        console.log(`CV_AUDIO_VALID=${publicationGates.audioValid ? 1 : 0}`);
        console.log(`CV_COLLECTORS_VALID=${publicationGates.collectorsValid ? 1 : 0}`);
        console.log(`CV_HISTORICAL_COVERAGE_VALID=${publicationGates.historicalCoverageValid ? 1 : 0}`);
        console.log(`CV_OFFICIAL_MATCH_VALID=${publicationGates.officialMatchValid ? 1 : 0}`);
        console.log(`CV_PUBLISH_READY=${publicationGates.publishReady ? 1 : 0}`);
        console.log('HOMOLOGATION_OK=' + reportPath);
        if (isRealSnapshot && !publicationGates.publishReady) {
            throw new Error(`Real-match publication gates failed: ${publicationGates.failedGates.join(',')}`);
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
    }
}

main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
});
