import { expect, test } from '@playwright/test';

function buildFixtureData({ matchId, leftSymbol, rightSymbol, roundCount, startOffsetMs = 0, includePreStartRound = false }) {
  const period = 300_000;
  const alignedOrigin = Date.UTC(2026, 10, 28, 12, 0, 0);
  const matchStart = alignedOrigin + startOffsetMs;
  const firstRequiredOpen = Math.ceil(matchStart / period) * period;
  const officialRounds = [];
  let scoreLeft = 0;
  let scoreRight = 0;

  for (let i = 0; i < roundCount; i++) {
    const open = firstRequiredOpen + i * period;
    const close = open + period;
    const winner = i % 5 === 2 ? 'draw' : i % 2 === 0 ? 'left' : 'right';
    if (winner === 'left') scoreLeft++;
    if (winner === 'right') scoreRight++;
    officialRounds.push({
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

  const extraPreStartRound = includePreStartRound && firstRequiredOpen > alignedOrigin
    ? [{
        id: `${matchId}:${alignedOrigin}`,
        matchId,
        winner: 'right',
        ruleVersion: 'candle-battles-v1',
        leftStrength: 35,
        rightStrength: 80,
        confirmedAtTime: firstRequiredOpen,
        left: {
          symbol: leftSymbol,
          openTime: alignedOrigin,
          closeTime: firstRequiredOpen,
          updatedAt: firstRequiredOpen,
          open: 100,
          high: 100.5,
          low: 96,
          close: 97,
          volume: 900,
          confirmed: true,
          strength: 35,
        },
        right: {
          symbol: rightSymbol,
          openTime: alignedOrigin,
          closeTime: firstRequiredOpen,
          updatedAt: firstRequiredOpen,
          open: 200,
          high: 207,
          low: 199,
          close: 206,
          volume: 1100,
          confirmed: true,
          strength: 80,
        },
      }]
    : [];

  const end = firstRequiredOpen + roundCount * period + 35_000;
  const feed = {
    matchId,
    leftSymbol,
    rightSymbol,
    left: officialRounds[roundCount - 1].left,
    right: officialRounds[roundCount - 1].right,
    rounds: [...extraPreStartRound, ...officialRounds],
    status: 'finished',
    finished: true,
    matchStartTime: matchStart,
    matchEndTime: end,
    expectedRounds: roundCount,
    serverTime: end + 5000,
    scoreLeft,
    scoreRight,
  };

  const winnerSymbol = scoreLeft === scoreRight ? null : scoreLeft > scoreRight ? leftSymbol : rightSymbol;
  const officialMatch = {
    matchId,
    status: 'Completed',
    battleStatus: 'finished',
    leftSymbol,
    rightSymbol,
    scoreLeft,
    scoreRight,
    winnerSymbol,
    confrontationCount: roundCount,
    expectedConfrontations: roundCount,
    isFinished: true,
    rounds: officialRounds.map((r) => ({
      id: r.id,
      openTime: r.left.openTime,
      closeTime: r.left.closeTime,
      winner: r.winner,
    })),
  };

  const batches = [];
  let seq = 1;
  for (let i = 0; i < roundCount; i++) {
    const open = firstRequiredOpen + i * period;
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

  const earlyCount = Math.max(1, Math.floor(roundCount / 3));
  const middleCount = Math.max(1, Math.floor((roundCount * 2) / 3) - earlyCount);
  const lateCount = Math.max(1, roundCount - earlyCount - middleCount);
  const moneyFlowHistory = {
    matchId,
    leftSymbol,
    rightSymbol,
    matchStartTimeUtc: new Date(firstRequiredOpen).toISOString(),
    matchEndTimeUtc: new Date(firstRequiredOpen + roundCount * period).toISOString(),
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
      earlyCoveredRoundCount: earlyCount,
      middleCoveredRoundCount: middleCount,
      lateCoveredRoundCount: lateCount,
      timelineSpanRatio: 0.96,
      bucketMs: 1000,
    },
    batches,
  };

  return { feed, officialMatch, moneyFlowHistory };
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
    await addCss('/css/candle-battles-dialogue.css');
    if (arcadeTurboCapture) {
      await addCss('/css/candle-battles-arcade-turbo.css');
    } else {
      await addCss('/css/candle-battles-video-capture.css');
    }

    const leftShort = leftSymbol.replace(/USDT$/i, '');
    const rightShort = rightSymbol.replace(/USDT$/i, '');
    const assetPanelHtml = (side, shortName) => `
      <section class="candle-battles__asset candle-battles__asset--${side}">
        <div class="candle-battles__asset-heading">
          <img data-cb="${side}Logo" alt="" />
          <span class="candle-battles__logo-fallback" data-cb="${side}LogoFallback" hidden>${shortName.slice(0, 3)}</span>
          <div>
            <h2 data-cb="${side}Asset">${shortName}</h2>
            <strong data-cb="${side}Price">—</strong>
            <em data-cb="${side}Change">—</em>
          </div>
        </div>
        <div class="candle-battles__metrics">
          <div><small>STRENGTH</small><strong data-cb="${side}Strength">—</strong></div>
          <div><small>VOLUME</small><strong data-cb="${side}Volume">—</strong></div>
          <div><small>5M</small><strong data-cb="${side}Delta">—</strong></div>
        </div>
      </section>`;

    if (arcadeTurboCapture) {
      document.body.innerHTML = `
        <main class="candle-arcade-turbo-capture" data-candle-arcade-turbo-capture="true" data-video-format="arcade_turbo">
          <section class="candle-battles candle-battles--arcade-turbo" data-arcade-turbo="true" data-video-format="arcade_turbo">
            <div class="candle-battles__dashboard" data-cb-shell>
              <div class="candle-battles__top">
                ${assetPanelHtml('left', leftShort)}
                <section class="candle-battles__countdown">
                  <h2>NEXT BATTLE</h2>
                  <div class="candle-battles__clock" data-cb="countdown">--:--</div>
                  <p data-cb="countdownCaption">CANDLE CLOSE</p>
                  <div class="candle-battles__progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-cb="progress"><i></i></div>
                  <small data-cb="countdownNote">Forming</small>
                </section>
                ${assetPanelHtml('right', rightShort)}
              </div>
              <div class="candle-battles__score-row">
                <div class="candle-battles__match-clock"><small>MATCH TIME</small><strong data-cb="matchTime">--:-- / 85:00</strong></div>
                <div class="candle-battles__scoreboard"><div><span data-cb="leftSymbol">${leftShort}</span><strong data-cb="leftScore">0</strong><b>VS</b><strong data-cb="rightScore">0</strong><span data-cb="rightSymbol">${rightShort}</span></div><small data-cb="round">ROUND — / ${rounds}</small></div>
                <div class="candle-battles__mode" data-cb="mode">ARCADE TURBO</div>
              </div>
            </div>
            <div id="arena" class="candle-battles__canvas">
              <div class="candle-battles__bubble" data-cb-bubble hidden><span data-cb-bubble-text></span></div>
              <div class="candle-battles__arena-status" data-cb="battleStatus"></div>
              <div class="candle-battles__force candle-battles__force--left"><small>STRENGTH</small><strong data-cb="leftArenaStrength">—</strong><div><i data-cb="leftForceFill"></i></div></div>
              <div class="candle-battles__force candle-battles__force--right"><small>STRENGTH</small><strong data-cb="rightArenaStrength">—</strong><div><i data-cb="rightForceFill"></i></div></div>
              <div class="candle-battles__final" data-cb="finalPanel" hidden><div><small>MATCH FINISHED</small><h2 data-cb="champion">—</h2><strong data-cb="finalScore">—</strong><p data-cb="finalDetails"></p></div></div>
            </div>
            <div class="candle-battles__bottom" data-cb-shell-bottom>
              <section class="candle-battles__card candle-battles__recent"><h2>RECENT BATTLES</h2><div data-cb="history"></div></section>
              <section class="candle-battles__card candle-battles__territory">
                <h2>TERRITORY CONTROL <small data-cb="territoryCount">0 / ${rounds}</small></h2>
                <div class="candle-battles__tiles" data-cb="territory"></div>
                <div class="candle-battles__territory-summary">
                  <span class="candle-battles__territory-team candle-battles__territory-team--left" data-cb="territoryLeftSymbol">${leftShort}</span>
                  <strong data-cb="territoryPercent">0.0% / 0.0%</strong>
                  <span class="candle-battles__territory-team candle-battles__territory-team--right" data-cb="territoryRightSymbol">${rightShort}</span>
                </div>
                <div class="candle-battles__domain" data-cb="domainBar"><i data-cb="domainFill"></i></div>
              </section>
              <section class="candle-battles__card candle-battles__info">
                <h2>MATCH INFO</h2>
                <dl>
                  <div><dt>CANDLE</dt><dd data-cb="candleState">—</dd></div>
                  <div><dt>TIME</dt><dd data-cb="infoMatchTime">—</dd></div>
                  <div><dt>ROUND</dt><dd data-cb="infoRound">—</dd></div>
                  <div><dt>SCORE</dt><dd data-cb="infoScore">—</dd></div>
                  <div><dt>STATUS</dt><dd data-cb="infoStatus">—</dd></div>
                </dl>
              </section>
            </div>
          </section>
        </main>`;
    } else {
      document.body.innerHTML = `
        <main class="candle-video-capture" data-candle-video-capture="true">
          <section class="candle-battles candle-battles--video-capture" data-video-capture="true">
            <div class="candle-battles__dashboard" data-cb-shell>
              <div class="candle-battles__score-row">
                <div class="candle-battles__match-clock"><small>MATCH TIME</small><strong data-cb="matchTime">--:-- / 90:00</strong></div>
                <div class="candle-battles__scoreboard"><div><span data-cb="leftSymbol">${leftShort}</span><strong data-cb="leftScore">0</strong><b>VS</b><strong data-cb="rightScore">0</strong><span data-cb="rightSymbol">${rightShort}</span></div><small data-cb="round">ROUND — / ${rounds}</small></div>
                <div class="candle-battles__mode" data-cb="mode">CANDLE BATTLE</div>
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
                  <span class="candle-battles__territory-team candle-battles__territory-team--left" data-cb="territoryLeftSymbol">${leftShort}</span>
                  <strong data-cb="territoryPercent">0.0% / 0.0%</strong>
                  <span class="candle-battles__territory-team candle-battles__territory-team--right" data-cb="territoryRightSymbol">${rightShort}</span>
                </div>
                <div class="candle-battles__domain" data-cb="domainBar"><i data-cb="domainFill"></i></div>
              </section>
            </div>
          </section>
        </main>`;
    }

    const mod = await import('/js/dist/candle-battles/game.20261205a.js');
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

test('Arcade Turbo plays normal-game accelerated 18-round and mid-interval 17-round battles with separated clocks and 3-third collectors', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const scenario of [
    { matchId: 46908, leftSymbol: 'SOLUSDT', rightSymbol: 'LTCUSDT', roundCount: 18, startOffsetMs: 0, includePreStartRound: false },
    { matchId: 47274, leftSymbol: 'PARTIUSDT', rightSymbol: 'WLDUSDT', roundCount: 17, startOffsetMs: 7068, includePreStartRound: true },
  ]) {
    const fixture = buildFixtureData(scenario);
    await mountCompactSurface(page, {
      arcadeTurboCapture: true,
      leftSymbol: scenario.leftSymbol,
      rightSymbol: scenario.rightSymbol,
      rounds: scenario.roundCount,
    });

    const scanResult = await page.evaluate(({ feed, officialMatch, moneyFlowHistory }) => {
      window.engine.receiveOfficialMatch(officialMatch);
      window.engine.receive(feed, true);
      window.engine.receiveMoneyFlowHistory(moneyFlowHistory);

      const cap = window.__candleBattleCapture;
      if (!cap || cap.format !== 'arcade_turbo') throw new Error('Expected arcade_turbo contract');
      const st = cap.getState();
      if (!st.isFinished || !st.moneyFlowAvailable) throw new Error('Match not ready with Money Flow');
      if (!st.officialMatchValid) throw new Error('Expected pre-start round filtering to match official count');

      const scanned = cap.scanFullTimeline({
        videoStartSeconds: 0,
        videoEndSeconds: 120,
        roundWindowSeconds: 100,
        finaleWindowSeconds: 20,
        captureFps: 15,
      });

      // Step into end of video so DOM HUD reflects settled normal-game finale without REPLAY markers
      cap.prepareSegment({ videoStartSeconds: 117, videoEndSeconds: 120, roundWindowSeconds: 100, finaleWindowSeconds: 20, captureFps: 15 });
      const endState = cap.stepTo(118);

      const sectionEl = document.querySelector('section.candle-battles');
      const finalEl = document.querySelector('[data-cb="finalPanel"]');
      const countdownRect = document.querySelector('.candle-battles__countdown')?.getBoundingClientRect();
      const leftAssetRect = document.querySelector('.candle-battles__asset--left')?.getBoundingClientRect();
      const rightAssetRect = document.querySelector('.candle-battles__asset--right')?.getBoundingClientRect();
      const bottomRect = document.querySelector('.candle-battles__bottom')?.getBoundingClientRect();

      return {
        format: cap.format,
        hasVideoCaptureClass: sectionEl?.classList.contains('candle-battles--video-capture') ?? false,
        modeBadge: document.querySelector('[data-cb="mode"]')?.textContent?.trim(),
        tileCount: document.querySelectorAll('[data-cb="territory"] > i').length,
        recentCount: document.querySelectorAll('[data-cb="history"] > div').length,
        infoRound: document.querySelector('[data-cb="infoRound"]')?.textContent?.trim(),
        finalVisible: Boolean(finalEl && !finalEl.hidden),
        hasReplayText: document.body.innerText.includes('REPLAY'),
        hudFitsViewport: Boolean(
          countdownRect && countdownRect.height > 40
          && leftAssetRect && leftAssetRect.height > 40
          && rightAssetRect && rightAssetRect.height > 40
          && bottomRect && bottomRect.bottom <= 721
        ),
        endState,
        scanned,
      };
    }, fixture);

    expect(scanResult.format).toBe('arcade_turbo');
    expect(scanResult.hasVideoCaptureClass).toBe(false);
    expect(scanResult.tileCount).toBe(scenario.roundCount);
    expect(scanResult.recentCount).toBe(3);
    expect(scanResult.infoRound).toBe(`${scenario.roundCount} / ${scenario.roundCount}`);
    expect(scanResult.finalVisible).toBe(true);
    expect(scanResult.hasReplayText).toBe(false);
    expect(scanResult.hudFitsViewport).toBe(true);

    const finalState = scanResult.scanned.finalState;
    expect(finalState.historyPoints).toBe(scenario.roundCount);
    expect(finalState.completedRounds).toBe(scenario.roundCount);
    expect(finalState.scoreMatchesOfficial).toBe(true);
    expect(finalState.officialMatchValid).toBe(true);
    expect(finalState.visualClock.combatVisualScale).toBeLessThan(3);
    expect(finalState.visualClock.moneyFlowVisualScale).toBe(1);
    expect(finalState.logicalMatchState.renderedRounds.length).toBe(scenario.roundCount);

    const mf = scanResult.scanned.moneyFlowMetrics;
    expect(mf.moneyFlowEventsProcessed).toBe(fixture.moneyFlowHistory.batches.length);
    expect(mf.positiveBagsEmitted).toBeGreaterThan(0);
    expect(mf.negativeBagsEmitted).toBeGreaterThan(0);
    expect(mf.angelCyclesCompleted).toBeGreaterThan(0);
    expect(mf.demonCyclesCompleted).toBeGreaterThan(0);
    expect(mf.coveredBattleThirds).toBe(3);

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
  await page.setViewportSize({ width: 1280, height: 720 });
  const fixture = buildFixtureData({ matchId: 46908, leftSymbol: 'SOLUSDT', rightSymbol: 'LTCUSDT', roundCount: 18 });
  await mountCompactSurface(page, {
    arcadeTurboCapture: true,
    leftSymbol: 'SOLUSDT',
    rightSymbol: 'LTCUSDT',
    rounds: 18,
  });

  const continuity = await page.evaluate(async ({ feed, officialMatch, moneyFlowHistory }) => {
    window.engine.receiveOfficialMatch(officialMatch);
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
  expect(continuity.segmentState.visualClock.visualElapsedSeconds).toBeCloseTo(continuity.continuousState.visualClock.visualElapsedSeconds, 2);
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
