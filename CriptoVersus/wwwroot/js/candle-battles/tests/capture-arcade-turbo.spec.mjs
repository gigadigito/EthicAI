import { expect, test } from '@playwright/test';

function buildFixtureData({ matchId, leftSymbol, rightSymbol, roundCount }) {
  const period = 300_000;
  const start = Date.UTC(2026, 10, 28, 12, 0, 0);
  const rounds = [];
  let scoreLeft = 0;
  let scoreRight = 0;

  for (let i = 0; i < roundCount; i++) {
    const open = start + i * period;
    const close = open + period;
    const winner = i % 5 === 2 ? 'draw' : i % 2 === 0 ? 'left' : 'right';
    if (winner === 'left') scoreLeft++;
    if (winner === 'right') scoreRight++;
    rounds.push({
      id: `${matchId}:${open}`,
      matchId,
      winner,
      ruleVersion: 'candle-battles-v1',
      leftStrength: winner === 'left' ? 76 : 42,
      rightStrength: winner === 'right' ? 74 : 44,
      confirmedAtTime: close,
      left: {
        symbol: leftSymbol,
        openTime: open,
        closeTime: close,
        updatedAt: close,
        open: 100,
        high: winner === 'left' ? 104 : 101,
        low: winner === 'left' ? 99 : 96,
        close: winner === 'left' ? 103 : 97.5,
        volume: 1500 + i * 75,
        confirmed: true,
        strength: winner === 'left' ? 76 : 42,
      },
      right: {
        symbol: rightSymbol,
        openTime: open,
        closeTime: close,
        updatedAt: close,
        open: 200,
        high: winner === 'right' ? 208 : 202,
        low: winner === 'right' ? 198 : 193,
        close: winner === 'right' ? 206 : 195,
        volume: 1800 + i * 65,
        confirmed: true,
        strength: winner === 'right' ? 74 : 44,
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
    serverTime: end + 5000,
    scoreLeft,
    scoreRight,
  };

  const batches = [];
  let seq = 1;
  for (let i = 0; i < roundCount; i++) {
    const open = start + i * period;
    for (const side of ['left', 'right']) {
      const symbol = side === 'left' ? leftSymbol : rightSymbol;
      for (const slot of [0, 1, 2, 3]) {
        const t = new Date(open + 15_000 + slot * 65_000).toISOString();
        const positive = slot % 2 === 0;
        const buyQ = positive ? 26000 : 4000;
        const sellQ = positive ? 4000 : 28000;
        batches.push({
          id: seq,
          matchId,
          side,
          symbol,
          sourceId: `e2e-${side}`,
          sequence: seq++,
          windowStartUtc: t,
          windowEndUtc: t,
          eventTimeUtc: t,
          tradeCount: 24,
          takerBuyQuote: String(buyQ),
          takerSellQuote: String(sellQ),
          netQuote: String(buyQ - sellQ),
          totalBaseQuantity: '50',
          takerBuyBaseQuantity: positive ? '40' : '10',
          takerSellBaseQuantity: positive ? '10' : '40',
          firstPrice: '100',
          lastPrice: positive ? '101' : '99',
          highPrice: '102',
          lowPrice: '98',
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
      isSyntheticFixture: false,
      totalBatches: batches.length,
      batchesWithQuotes: batches.length,
      legacyBatchesWithoutQuotes: 0,
      leftBatches: batches.length / 2,
      rightBatches: batches.length / 2,
      buyBatches: batches.length,
      sellBatches: batches.length,
      partialBatches: 0,
      totalTakerBuyQuoteLeft: 1_000_000,
      totalTakerSellQuoteLeft: 1_000_000,
      totalTakerBuyQuoteRight: 1_000_000,
      totalTakerSellQuoteRight: 1_000_000,
      coveredRoundCount: roundCount,
      expectedRoundCount: roundCount,
      coverageRatio: 1,
      bucketMs: 1000,
    },
    batches,
  };

  return { feed, moneyFlowHistory };
}

async function mountCompactSurface(page, { arcadeTurboCapture, leftSymbol, rightSymbol, rounds }) {
  await page.goto('/js/candle-battles/tests/shell.html?autoplay=0&localLogos=1');
  await page.waitForFunction(() => Boolean(window.ready && window.engine));

  await page.evaluate(async ({ arcadeTurboCapture, leftSymbol, rightSymbol, rounds }) => {
    window.engine.dispose();
    document.head.querySelectorAll('link[data-test-css]').forEach((el) => el.remove());

    const addCss = (href) => new Promise((resolve) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.testCss = '1';
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
    await addCss('/css/candle-battles-video-capture.css');
    if (arcadeTurboCapture) {
      await addCss('/css/candle-battles-arcade-turbo.css');
    }

    const modeBadge = arcadeTurboCapture ? 'ARCADE TURBO' : 'CANDLE BATTLE';
    document.body.innerHTML = `
      <main class="candle-video-capture ${arcadeTurboCapture ? 'candle-video-capture--arcade-turbo' : ''}" data-candle-video-capture="true">
        <section class="candle-battles candle-battles--video-capture ${arcadeTurboCapture ? 'candle-battles--arcade-turbo' : ''}"
                 data-video-capture="true"
                 ${arcadeTurboCapture ? 'data-video-format="arcade_turbo"' : ''}>
          <div class="candle-battles__dashboard" data-cb-shell>
            <div class="candle-battles__score-row">
              <div class="candle-battles__match-clock"><small>MATCH TIME</small><strong data-cb="matchTime">--:-- / 90:00</strong></div>
              <div class="candle-battles__scoreboard"><div><span data-cb="leftSymbol">${leftSymbol}</span><strong data-cb="leftScore">0</strong><b>VS</b><strong data-cb="rightScore">0</strong><span data-cb="rightSymbol">${rightSymbol}</span></div><small data-cb="round">ROUND — / ${rounds}</small></div>
              <div class="candle-battles__mode" data-cb="mode">${modeBadge}</div>
            </div>
          </div>
          <div id="arena" class="candle-battles__canvas">
            <div class="candle-battles__bubble" data-cb-bubble hidden><span data-cb-bubble-text></span></div>
            <div class="candle-battles__arena-status" data-cb="battleStatus"></div>
            <div class="candle-battles__force candle-battles__force--left"><small>STRENGTH</small><strong data-cb="leftArenaStrength">—</strong><div><i data-cb="leftForceFill"></i></div></div>
            <div class="candle-battles__force candle-battles__force--right"><small>STRENGTH</small><strong data-cb="rightArenaStrength">—</strong><div><i data-cb="rightForceFill"></i></div></div>
          </div>
          <div class="candle-battles__bottom" data-cb-shell-bottom>
            <section class="candle-battles__card candle-battles__territory">
              <h2>TERRITORY CONTROL <small data-cb="territoryCount">0 / ${rounds}</small></h2>
              <div class="candle-battles__tiles" data-cb="territory"></div>
              <div class="candle-battles__territory-summary">
                <span class="candle-battles__territory-team candle-battles__territory-team--left" data-cb="territoryLeftSymbol">${leftSymbol}</span>
                <strong data-cb="territoryPercent">0.0% / 0.0%</strong>
                <span class="candle-battles__territory-team candle-battles__territory-team--right" data-cb="territoryRightSymbol">${rightSymbol}</span>
              </div>
              <div class="candle-battles__domain" data-cb="domainBar"><i data-cb="domainFill"></i></div>
            </section>
          </div>
        </section>
      </main>`;

    const mod = await import('/js/dist/candle-battles/game.20261129a.js');
    const tinySvg = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIvPg==';
    window.engine = await mod.create(document.querySelector('#arena'), {
      mode: 'live',
      culture: 'en',
      reducedMotion: false,
      autoplay: false,
      videoCapture: !arcadeTurboCapture,
      arcadeTurboCapture,
      moneyFlowVisualEffects: false,
      moneyFlowCollectorsEnabled: false,
      localLogos: { [leftSymbol]: tinySvg, [rightSymbol]: tinySvg },
      labels: {
        arcade: 'Arcade', forming: 'Forming', waiting: 'Waiting', finished: 'Finished',
        matchTime: 'MATCH TIME', nextBattle: '5-MINUTE CANDLES', round: 'ROUND', fight: 'FIGHT!',
        wins: 'WINS', matchFinished: 'MATCH FINISHED', finalScore: 'FINAL SCORE', draw: 'DRAW',
        strength: 'STRENGTH', nextStrength: 'NEXT', champion: 'CHAMPION', territory: 'TERRITORY CONTROL',
      },
    });
  }, { arcadeTurboCapture, leftSymbol, rightSymbol, rounds });
}

test('Arcade Turbo plays 18-round and 17-round battles with complete Angels, Demons, dynamic territory, and deduplicated 3-layer audio timeline', async ({ page }) => {
  for (const scenario of [
    { matchId: 46908, leftSymbol: 'SOLUSDT', rightSymbol: 'LTCUSDT', roundCount: 18 },
    { matchId: 47010, leftSymbol: 'XRPUSDT', rightSymbol: 'ADAUSDT', roundCount: 17 },
  ]) {
    const fixture = buildFixtureData(scenario);
    await mountCompactSurface(page, {
      arcadeTurboCapture: true,
      leftSymbol: scenario.leftSymbol,
      rightSymbol: scenario.rightSymbol,
      rounds: scenario.roundCount,
    });

    const scanResult = await page.evaluate(({ feed, moneyFlowHistory }) => {
      window.engine.receive(feed, true);
      window.engine.receiveMoneyFlowHistory(moneyFlowHistory);

      const cap = window.__candleBattleCapture;
      if (!cap || cap.format !== 'arcade_turbo') throw new Error('Expected arcade_turbo contract');
      const st = cap.getState();
      if (!st.isFinished || !st.moneyFlowAvailable) throw new Error('Match not ready with Money Flow');

      const scanned = cap.scanFullTimeline({
        videoStartSeconds: 0,
        videoEndSeconds: 120,
        roundWindowSeconds: 100,
        finaleWindowSeconds: 20,
        captureFps: 15,
      });

      const modeBadge = document.querySelector('[data-cb="mode"]')?.textContent?.trim();
      const tileCount = document.querySelectorAll('[data-cb="territory"] > i').length;
      const hasReplayText = document.body.innerText.includes('REPLAY');
      return {
        format: cap.format,
        modeBadge,
        tileCount,
        hasReplayText,
        scanned,
      };
    }, fixture);

    expect(scanResult.format).toBe('arcade_turbo');
    expect(scanResult.modeBadge).toBe('ARCADE TURBO');
    expect(scanResult.tileCount).toBe(scenario.roundCount);
    expect(scanResult.hasReplayText).toBe(false);
    expect(scanResult.scanned.finalState.historyPoints).toBe(scenario.roundCount);
    expect(scanResult.scanned.finalState.completedRounds).toBe(scenario.roundCount);
    expect(scanResult.scanned.finalState.scoreMatchesOfficial).toBe(true);

    const mf = scanResult.scanned.moneyFlowMetrics;
    expect(mf.moneyFlowEventsProcessed).toBe(fixture.moneyFlowHistory.batches.length);
    expect(mf.positiveBagsEmitted).toBeGreaterThan(0);
    expect(mf.negativeBagsEmitted).toBeGreaterThan(0);
    expect(mf.angelCyclesCompleted).toBeGreaterThan(0);
    expect(mf.demonCyclesCompleted).toBeGreaterThan(0);

    const timeline = scanResult.scanned.audioTimeline;
    expect(timeline.audit.combatEvents).toBeGreaterThan(0);
    expect(timeline.audit.angelEvents).toBeGreaterThan(0);
    expect(timeline.audit.demonEvents).toBeGreaterThan(0);
    expect(timeline.audit.moneyFlowEvents).toBeGreaterThan(0);
    expect(timeline.audit.finaleEvents).toBeGreaterThan(0);

    const ids = timeline.events.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test('Arcade Turbo preserves bit-exact segment continuity and leaves replay_cinematic untouched', async ({ page }) => {
  const fixture = buildFixtureData({ matchId: 46908, leftSymbol: 'SOLUSDT', rightSymbol: 'LTCUSDT', roundCount: 18 });
  await mountCompactSurface(page, {
    arcadeTurboCapture: true,
    leftSymbol: 'SOLUSDT',
    rightSymbol: 'LTCUSDT',
    rounds: 18,
  });

  const continuity = await page.evaluate(async ({ feed, moneyFlowHistory }) => {
    window.engine.receive(feed, true);
    window.engine.receiveMoneyFlowHistory(moneyFlowHistory);
    const cap = window.__candleBattleCapture;

    await cap.prepareSegment({ videoStartSeconds: 0, videoEndSeconds: 40, roundWindowSeconds: 100, finaleWindowSeconds: 20, captureFps: 15 });
    for (let k = 0; k <= 450; k++) {
      cap.stepTo(k / 15);
    }
    const continuousState = cap.getState();
    const continuousMf = cap.getMoneyFlowMetrics();

    await cap.prepareSegment({ videoStartSeconds: 30, videoEndSeconds: 40, roundWindowSeconds: 100, finaleWindowSeconds: 20, captureFps: 15 });
    const segmentState = cap.stepTo(30);
    const segmentMf = cap.getMoneyFlowMetrics();

    return { continuousState, continuousMf, segmentState, segmentMf };
  }, fixture);

  expect(continuity.segmentState.completedRounds).toBe(continuity.continuousState.completedRounds);
  expect(continuity.segmentState.renderedScore).toEqual(continuity.continuousState.renderedScore);
  expect(continuity.segmentMf.moneyFlowEventsProcessed).toBe(continuity.continuousMf.moneyFlowEventsProcessed);
  expect(continuity.segmentMf.angelCyclesStarted).toBe(continuity.continuousMf.angelCyclesStarted);
  expect(continuity.segmentMf.demonCyclesStarted).toBe(continuity.continuousMf.demonCyclesStarted);

  // Verify replay_cinematic remains strictly isolated without Money Flow or arcade_turbo format markers
  await mountCompactSurface(page, {
    arcadeTurboCapture: false,
    leftSymbol: 'SOLUSDT',
    rightSymbol: 'LTCUSDT',
    rounds: 18,
  });

  const replayCheck = await page.evaluate(({ feed }) => {
    window.engine.receive(feed, true);
    const cap = window.__candleBattleCapture;
    return {
      format: cap.format,
      capabilities: cap.capabilities,
      hasFormatAttr: document.querySelector('[data-video-format]') !== null,
      state: cap.getState(),
    };
  }, fixture);

  expect(replayCheck.format).toBe('replay_cinematic');
  expect(replayCheck.capabilities.includes('arcadeTurbo')).toBe(false);
  expect(replayCheck.hasFormatAttr).toBe(false);
  expect(replayCheck.state.videoFormat).toBe('replay_cinematic');
});
