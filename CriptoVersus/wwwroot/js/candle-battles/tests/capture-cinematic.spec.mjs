import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { packFrameBundle } from '../../../../tools/candle-battles/candle-battle-planner.mjs';
import { encodeFrameBundleToMp4 } from '../../../../tools/candle-battles/capture-full-candle-battle.mjs';

const CHECKPOINTS = [
  { videoSeconds: 0, historySeconds: 0, score: { left: 0, right: 0 }, completedRounds: 0, completed: false },
  { videoSeconds: 10, historySeconds: 540, score: { left: 1, right: 0 }, completedRounds: 1, completed: false },
  { videoSeconds: 30, historySeconds: 1620, score: { left: 3, right: 2 }, completedRounds: 5, completed: false },
  { videoSeconds: 60, historySeconds: 3240, score: { left: 5, right: 5 }, completedRounds: 10, completed: false },
  { videoSeconds: 90, historySeconds: 4860, score: { left: 8, right: 8 }, completedRounds: 16, completed: false },
  { videoSeconds: 100, historySeconds: 5400, score: { left: 8, right: 10 }, completedRounds: 18, completed: true, finalePhase: 'MATCH_FINISHED' },
  { videoSeconds: 110, historySeconds: 5400, score: { left: 8, right: 10 }, completedRounds: 18, completed: true, finalePhase: 'VICTORY_CELEBRATION' },
  { videoSeconds: 119, historySeconds: 5400, score: { left: 8, right: 10 }, completedRounds: 18, completed: true, finalePhase: 'SOCIAL_FINAL_POSE' }
];

const WINNERS_46908 = [
  'left', 'right', 'left', 'left', 'right', 'right',
  'left', 'right', 'left', 'right', 'right', 'left',
  'right', 'left', 'right', 'left', 'right', 'right'
];

const ptLabels = {
  arcade: 'Batalha Arcade',
  forming: 'Candle em formação',
  waiting: 'Aguardando dois candles de 5M confirmados',
  finished: 'Finalizada',
  matchTime: 'TEMPO DA PARTIDA',
  nextBattle: 'CANDLES DE 5 MIN',
  round: 'RODADA',
  fight: 'LUTA!',
  wins: 'VENCE',
  matchFinished: 'PARTIDA ENCERRADA',
  finalScore: 'PLACAR FINAL',
  incomplete: 'RESULTADO INCOMPLETO',
  recent: 'ÚLTIMOS EMBATES',
  lines: 'LINHAS COMPLETAS',
  page: 'PÁGINA',
  territory: 'CONTROLE DE TERRITÓRIO',
  draw: 'EMPATE',
  strength: 'FORÇA',
  nextStrength: 'PRÓXIMA FORÇA',
  crushing: 'VITÓRIA ESMAGADORA',
  combo: 'COMBO!',
  domination: 'DOMINAÇÃO!',
  comeback: 'VIRADA!',
  candleClose: 'Fechamento do candle de 5 minutos',
  awaitingClose: 'Aguardando confirmação do fechamento',
  viewAll: 'Ver todos',
  information: 'INFORMAÇÕES DA PARTIDA',
  candleState: 'Estado do candle',
  status: 'Status',
  champion: 'Campeão',
  watchReplay: 'Assistir replay',
  volume: 'Geral',
  change5m: 'VARIAÇÃO 5M',
  currentBattle: 'Embate atual',
  buy: 'Compra',
  sell: 'Venda',
  buyPressure: 'Pressão Compradora',
  sellPressure: 'Pressão Vendedora'
};

function makeMatch46908Feed() {
  const PERIOD = 300_000;
  const start = Date.UTC(2026, 10, 28, 12, 0, 0);
  let leftPrice = 42.5;
  let rightPrice = 89.2;
  const rounds = WINNERS_46908.map((winner, index) => {
    const openTime = start + index * PERIOD;
    const closeTime = openTime + PERIOD;
    const leftPct = winner === 'left' ? 0.008 + (index % 3) * 0.004 : -0.006 - (index % 2) * 0.003;
    const rightPct = winner === 'right' ? 0.009 + (index % 3) * 0.004 : -0.005 - (index % 2) * 0.003;
    const lClose = Number((leftPrice * (1 + leftPct)).toFixed(4));
    const rClose = Number((rightPrice * (1 + rightPct)).toFixed(4));
    const lHigh = Number((Math.max(leftPrice, lClose) * 1.003).toFixed(4));
    const lLow = Number((Math.min(leftPrice, lClose) * 0.997).toFixed(4));
    const rHigh = Number((Math.max(rightPrice, rClose) * 1.003).toFixed(4));
    const rLow = Number((Math.min(rightPrice, rClose) * 0.997).toFixed(4));
    const left = {
      symbol: 'SOXLBUSDT', openTime, closeTime, updatedAt: closeTime,
      open: leftPrice, high: lHigh, low: lLow, close: lClose,
      volume: 12000 + index * 350, confirmed: true,
      strength: winner === 'left' ? 78 : 34
    };
    const right = {
      symbol: 'LTCUSDT', openTime, closeTime, updatedAt: closeTime,
      open: rightPrice, high: rHigh, low: rLow, close: rClose,
      volume: 24000 + index * 480, confirmed: true,
      strength: winner === 'right' ? 82 : 31
    };
    leftPrice = lClose;
    rightPrice = rClose;
    return {
      id: `46908:5m:${openTime}`,
      matchId: 46908,
      left,
      right,
      winner,
      ruleVersion: 'candle-battle-v1',
      leftStrength: left.strength,
      rightStrength: right.strength
    };
  });
  return {
    matchId: 46908,
    leftSymbol: 'SOXLBUSDT',
    rightSymbol: 'LTCUSDT',
    left: null,
    right: null,
    rounds,
    status: 'finished',
    finished: true,
    matchStartTime: start,
    matchEndTime: start + 18 * PERIOD,
    expectedRounds: 18,
    scoreLeft: 8,
    scoreRight: 10
  };
}

const makeLogoSvg = (text, bg, fg) => 'data:image/svg+xml;base64,' + Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="${bg}" stroke="${fg}" stroke-width="3"/><text x="32" y="38" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="bold" fill="${fg}">${text}</text></svg>`
).toString('base64');

const localLogos = {
  SOXLBUSDT: makeLogoSvg('SOXLB', '#16280d', '#b8ff00'),
  SOXLB: makeLogoSvg('SOXLB', '#16280d', '#b8ff00'),
  LTCUSDT: makeLogoSvg('LTC', '#0b2930', '#31d3d0'),
  LTC: makeLogoSvg('LTC', '#0b2930', '#31d3d0')
};

async function mountMatch46908VideoCapture(page, urlPath = '/js/candle-battles/tests/capture-video.html') {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(urlPath);
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  if (urlPath.includes('shell.html')) {
    await page.addStyleTag({ path: 'wwwroot/css/candle-battles-video-capture.css' });
  }
  const feed = makeMatch46908Feed();
  await page.evaluate(async ({ feedData, labels, logos }) => {
    window.engine?.dispose?.();
    const host = document.querySelector('#arena');
    host.replaceChildren(
      ...Array.from(host.children).filter(el => el.tagName !== 'CANVAS')
    );
    if (!host.querySelector('[data-cb-bubble]')) {
      const bubble = document.createElement('div');
      bubble.className = 'candle-battles__bubble';
      bubble.setAttribute('data-cb-bubble', '');
      bubble.hidden = true;
      const span = document.createElement('span');
      span.setAttribute('data-cb-bubble-text', '');
      bubble.append(span);
      host.prepend(bubble);
    }
    const { create } = await import('/js/dist/candle-battles/game.js');
    window.engine = await create(host, {
      mode: 'live',
      culture: 'pt',
      reducedMotion: false,
      videoCapture: true,
      autoplay: false,
      moneyFlowVisualEffects: true,
      moneyFlowCollectorsEnabled: true,
      localLogos: logos,
      labels
    });
    window.engine.receive(feedData, true);
  }, { feedData: feed, labels: ptLabels, logos: localLogos });
  await page.waitForFunction(() => window.__candleBattleCapture?.getState?.().state === 'ready');
}

test('match 46908 cinematic capture obeys 1280x720 framing, 54x+20s timeline, full fighters, territory bar, and hides replay UI/modal', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mountMatch46908VideoCapture(page);

  const screenshotsDir = resolve(testInfo.outputDir, 'match-46908-checkpoints');
  await mkdir(screenshotsDir, { recursive: true });
  const hashes = [];

  for (const cp of CHECKPOINTS) {
    const startSec = cp.videoSeconds === 119 ? 115 : cp.videoSeconds;
    await page.evaluate(async ({ startSec, targetSec }) => {
      await window.__candleBattleCapture.prepareSegment({
        videoStartSeconds: startSec,
        videoEndSeconds: Math.min(120, startSec + 10),
        roundWindowSeconds: 100,
        finaleWindowSeconds: 20
      });
      if (targetSec > startSec) {
        for (let t = startSec + 0.25; t <= targetSec + 0.0001; t += 0.25) {
          window.__candleBattleCapture.stepTo(Math.min(targetSec, t));
        }
      } else {
        window.__candleBattleCapture.stepTo(targetSec);
      }
    }, { startSec, targetSec: cp.videoSeconds });

    const inspection = await page.evaluate(() => {
      const engine = window.engine;
      const cap = window.__candleBattleCapture.getState();
      const canvas = document.querySelector('#arena canvas');
      const dashboard = document.querySelector('.candle-battles__dashboard');
      const bottom = document.querySelector('.candle-battles__bottom');
      const territory = document.querySelector('.candle-battles__territory');
      const tiles = [...document.querySelectorAll('[data-cb="territory"] i')];
      const finalPanel = document.querySelector('[data-cb="finalPanel"]');
      const toolbar = document.querySelector('.candle-battles__toolbar');
      const topCards = document.querySelector('.candle-battles__top');
      const domainBar = document.querySelector('[data-cb="domainBar"]') ?? document.querySelector('.candle-battles__domain');
      const domainFill = document.querySelector('[data-cb="domainFill"]');

      const box = el => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          left: r.left, top: r.top, right: r.right, bottom: r.bottom,
          width: r.width, height: r.height,
          visible: style.display !== 'none' && style.visibility !== 'hidden' && !el.hidden && r.width > 0 && r.height > 0
        };
      };

      const fighterBounds = side => {
        const f = engine[side];
        const worldX = f.root.x + f.sprite.x;
        const footY = f.root.y + f.sprite.y;
        const headTopY = footY - 125 * f.sprite.scaleY;
        const wickTopY = f.geometry ? f.root.y - 60 + f.geometry.highY : headTopY;
        const wickBottomY = f.geometry ? f.root.y - 60 + f.geometry.lowY : footY;
        return {
          worldX,
          footY,
          headTopY,
          wickTopY,
          wickBottomY,
          hasGeometry: !!f.geometry,
          overlays: f.overlayKinds,
          finalState: f.finalVisualState
        };
      };

      return {
        cap,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        bodyText: document.body.innerText,
        modeText: document.querySelector('[data-cb="mode"]')?.textContent ?? '',
        matchTimeText: document.querySelector('[data-cb="matchTime"]')?.textContent ?? '',
        roundText: document.querySelector('[data-cb="round"]')?.textContent ?? '',
        leftScoreText: document.querySelector('[data-cb="leftScore"]')?.textContent ?? '',
        rightScoreText: document.querySelector('[data-cb="rightScore"]')?.textContent ?? '',
        battleStatusText: document.querySelector('[data-cb="battleStatus"]')?.textContent ?? '',
        territoryCountText: document.querySelector('[data-cb="territoryCount"]')?.textContent ?? '',
        territoryPercentText: document.querySelector('[data-cb="territoryPercent"]')?.textContent ?? '',
        canvasBox: box(canvas),
        dashboardBox: box(dashboard),
        bottomBox: box(bottom),
        territoryBox: box(territory),
        tileCount: tiles.length,
        leftTiles: tiles.filter(t => t.classList.contains('is-left')).length,
        rightTiles: tiles.filter(t => t.classList.contains('is-right')).length,
        tileMinHeight: tiles.length ? Math.min(...tiles.map(t => t.getBoundingClientRect().height)) : 0,
        domainBarBox: box(domainBar),
        domainBarEmpty: domainBar?.classList.contains('is-empty') ?? false,
        domainFillWidth: domainFill?.style.width ?? '',
        finalPanelVisible: !!box(finalPanel)?.visible,
        toolbarVisible: !!box(toolbar)?.visible,
        topCardsVisible: !!box(topCards)?.visible,
        flowPanelsSize: engine.flowPanels?.size ?? 0,
        hasMoneyFlowController: !!engine.moneyFlow,
        stadiumTextureUsed: !!engine.stadiumImage,
        leftFighter: fighterBounds('left'),
        rightFighter: fighterBounds('right')
      };
    });

    // 1. No replay UI, no top cards, no white modal, no Money Flow 0 USDT panels
    expect(inspection.scrollWidth).toBeLessThanOrEqual(1280);
    expect(inspection.scrollHeight).toBeLessThanOrEqual(720);
    expect(inspection.bodyText).not.toMatch(/\bREPLAY\b/i);
    expect(inspection.bodyText).not.toContain('Assistir replay');
    expect(inspection.bodyText).not.toContain('0 USDT');
    expect(inspection.toolbarVisible).toBe(false);
    expect(inspection.topCardsVisible).toBe(false);
    expect(inspection.finalPanelVisible).toBe(false);
    expect(inspection.flowPanelsSize).toBe(0);
    expect(inspection.hasMoneyFlowController).toBe(false);
    expect(inspection.stadiumTextureUsed).toBe(true);

    // 2. Exact timeline & score consistency
    expect(inspection.cap.timelinePositionSeconds).toBeCloseTo(cp.videoSeconds, 2);
    expect(inspection.cap.historicalPositionSeconds).toBeCloseTo(cp.historySeconds, 1);
    expect(inspection.cap.historicalSpeed).toBe(54);
    expect(inspection.cap.completedRounds).toBe(cp.completedRounds);
    expect(inspection.cap.renderedScore).toEqual(cp.score);
    expect(inspection.cap.completed).toBe(cp.completed);
    expect(inspection.leftScoreText).toBe(String(cp.score.left));
    expect(inspection.rightScoreText).toBe(String(cp.score.right));
    if (cp.finalePhase) {
      expect(inspection.cap.finalePhase).toBe(cp.finalePhase);
    }

    // 3. Framing & full character visibility within 1280x720
    expect(inspection.dashboardBox.top).toBe(0);
    expect(inspection.dashboardBox.bottom).toBeLessThanOrEqual(105);
    expect(inspection.canvasBox.width).toBe(1280);
    expect(inspection.canvasBox.height).toBe(480);
    expect(inspection.canvasBox.top).toBeGreaterThanOrEqual(100);
    expect(inspection.canvasBox.bottom).toBeLessThanOrEqual(586);
    expect(inspection.territoryBox.visible).toBe(true);
    expect(inspection.territoryBox.bottom).toBeLessThanOrEqual(720);
    expect(inspection.tileCount).toBe(18);
    expect(inspection.leftTiles).toBe(cp.score.left);
    expect(inspection.rightTiles).toBe(cp.score.right);
    expect(inspection.tileMinHeight).toBeGreaterThanOrEqual(16);
    expect(inspection.domainBarBox.visible).toBe(true);
    expect(inspection.domainBarEmpty).toBe(cp.score.left + cp.score.right === 0);

    for (const fighter of [inspection.leftFighter, inspection.rightFighter]) {
      expect(fighter.hasGeometry).toBe(true);
      expect(fighter.worldX).toBeGreaterThan(80);
      expect(fighter.worldX).toBeLessThan(1200);
      expect(fighter.headTopY).toBeGreaterThan(45);
      expect(fighter.wickTopY).toBeGreaterThan(45);
      expect(fighter.footY).toBeLessThan(475);
      expect(fighter.wickBottomY).toBeLessThan(475);
    }

    if (cp.videoSeconds === 110 || cp.videoSeconds === 119) {
      expect(inspection.leftFighter.finalState).toBe('loser');
      expect(inspection.rightFighter.finalState).toBe('winner');
      expect(inspection.leftFighter.overlays).toEqual(expect.arrayContaining(['bruise', 'star', 'bandage']));
      expect(inspection.battleStatusText).toContain('Campeão: LTC');
    }

    const shotPath = resolve(screenshotsDir, `match-46908-${cp.videoSeconds}s.png`);
    const buffer = await page.screenshot({ path: shotPath });
    expect(buffer.byteLength).toBeGreaterThan(20_000);
    hashes.push(createHash('sha1').update(buffer).digest('hex'));
  }

  // Distinct visual states across checkpoints (no frozen stuck frame)
  expect(new Set(hashes).size).toBeGreaterThanOrEqual(7);
});

test('deterministic stepTo produces distinct animated frames and valid H.264 30fps MP4 via FFmpeg', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await mountMatch46908VideoCapture(page);

  await page.evaluate(async () => {
    await window.__candleBattleCapture.prepareSegment({
      videoStartSeconds: 100,
      videoEndSeconds: 102,
      roundWindowSeconds: 100,
      finaleWindowSeconds: 20
    });
  });

  const captureFps = 15;
  const totalCaptureFrames = 30;
  const jpegBuffers = [];
  const hashes = new Set();
  const stepStart = Date.now();
  for (let k = 0; k < totalCaptureFrames; k++) {
    const ts = 100 + k / captureFps;
    await page.evaluate(sec => window.__candleBattleCapture.stepTo(sec), ts);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 88 });
    jpegBuffers.push(jpeg);
    hashes.add(createHash('sha1').update(jpeg).digest('hex'));
  }
  const elapsedMs = Date.now() - stepStart;
  const finalState = await page.evaluate(() => {
    window.__candleBattleCapture.stepTo(102);
    return window.__candleBattleCapture.getState();
  });

  expect(finalState.timelinePositionSeconds).toBeCloseTo(102, 2);
  expect(hashes.size).toBeGreaterThanOrEqual(20);

  const bundle = packFrameBundle({ captureFps, width: 1280, height: 720 }, jpegBuffers);
  const workDir = resolve(testInfo.outputDir, 'ffmpeg-step-check');
  await mkdir(workDir, { recursive: true });
  const outMp4 = resolve(workDir, 'step-check.mp4');
  await rm(outMp4, { force: true });

  const encoded = await encodeFrameBundleToMp4({
    bundleBuffer: bundle,
    outputPath: outMp4,
    width: 1280,
    height: 720,
    fps: 30,
    captureFps,
    exactFrames: 60,
    expectedDuration: 2
  });

  expect(encoded.mp4Validation.frames).toBe(60);
  expect(encoded.mp4Validation.stream.codec_name).toBe('h264');
  expect(encoded.mp4Validation.stream.width).toBe(1280);
  expect(encoded.mp4Validation.stream.height).toBe(720);
  expect(encoded.mp4Validation.stream.avg_frame_rate).toBe('30/1');
  expect(encoded.mp4Validation.firstLuma).toBeGreaterThanOrEqual(2);
  expect(encoded.mp4Validation.lastLuma).toBeGreaterThanOrEqual(2);
  expect(encoded.realCaptureFps).toBeGreaterThanOrEqual(10);
  console.log(`DETERMINISTIC_STEP_BENCHMARK frames=${totalCaptureFrames} unique=${hashes.size} wallMs=${elapsedMs} realCaptureFps=${encoded.realCaptureFps.toFixed(2)}`);
});

test('defensive shell.html with videoCapture=true hides chrome/modal while videoCapture=false preserves normal replay', async ({ page }) => {
  test.setTimeout(90_000);

  // 1. Defensive shell.html with videoCapture=true
  await mountMatch46908VideoCapture(page, '/js/candle-battles/tests/shell.html?autoplay=0');
  await page.evaluate(async () => {
    await window.__candleBattleCapture.prepareSegment({
      videoStartSeconds: 119,
      videoEndSeconds: 120,
      roundWindowSeconds: 100,
      finaleWindowSeconds: 20
    });
    window.__candleBattleCapture.stepTo(120);
  });

  const videoShell = await page.evaluate(() => ({
    hasClass: document.querySelector('.candle-battles')?.classList.contains('candle-battles--video-capture'),
    finalHidden: document.querySelector('[data-cb="finalPanel"]')?.hidden,
    toolbarDisplay: getComputedStyle(document.querySelector('.candle-battles__toolbar')).display,
    topDisplay: getComputedStyle(document.querySelector('.candle-battles__top')).display,
    territoryVisible: getComputedStyle(document.querySelector('.candle-battles__territory')).display !== 'none',
    modeText: document.querySelector('[data-cb="mode"]')?.textContent
  }));
  expect(videoShell).toEqual({
    hasClass: true,
    finalHidden: true,
    toolbarDisplay: 'none',
    topDisplay: 'none',
    territoryVisible: true,
    modeText: 'PARTIDA ENCERRADA'
  });

  // 2. Normal interactive replay (videoCapture: false) remains untouched
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0');
  await page.addStyleTag({ path: 'Components/Shared/CandleBattlesHost.razor.css' });
  await page.waitForFunction(() => window.engine && window.ready);
  const feed = makeMatch46908Feed();
  await page.evaluate(f => {
    window.engine.receive(f, true);
    window.engine.command('replay');
    window.engine.command('end');
  }, feed);

  const normalReplay = await page.evaluate(() => ({
    toolbarVisible: getComputedStyle(document.querySelector('.candle-battles__toolbar')).display !== 'none',
    topVisible: getComputedStyle(document.querySelector('.candle-battles__top')).display !== 'none',
    modeText: document.querySelector('[data-cb="mode"]')?.textContent,
    finalHidden: document.querySelector('[data-cb="finalPanel"]')?.hidden,
    watchReplayText: document.querySelector('[data-cb="finalPanel"] button[data-cb-action="replay"]')?.textContent
  }));
  expect(normalReplay).toEqual({
    toolbarVisible: true,
    topVisible: true,
    modeText: 'REPLAY',
    finalHidden: false,
    watchReplayText: 'Watch replay'
  });
});
