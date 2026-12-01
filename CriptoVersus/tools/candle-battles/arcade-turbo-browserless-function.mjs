import { packArcadeTurboFrameBundle } from './arcade-turbo-planner.mjs';

const browserlessBody = String.raw`async ({ page, context }) => {
  const startedAt = Date.now();
  const deadline = startedAt + Number(context.executionBudgetMs ?? 55000);
  const fail = (message, code) => { const error = new Error(message); error.captureCode = code; return error; };
  const remaining = () => Math.max(0, deadline - Date.now());
  const withTimeout = async (promise, ms, stage) => {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => { timer = setTimeout(() => reject(fail(stage + ' timed out', stage.toUpperCase() + '_TIMEOUT')), Math.min(ms, remaining())); })
      ]);
    } finally {
      clearTimeout(timer);
    }
  };

  const expected = context.authorizedNavigation;
  const origin = expected ? expected.protocol + '//' + expected.hostname + (expected.port ? ':' + expected.port : '') : '';
  const href = expected ? origin + expected.pathname + expected.search : '';
  const allowedPath = /^\/(?:en|pt|zh|es|fr|de|it|ja|hi)\/tv\/candle-battle\/[1-9]\d*\/match$/;
  if (!expected
      || (expected.protocol !== 'https:' && expected.protocol !== 'http:')
      || expected.href !== href
      || context.targetUrl !== href
      || expected.search !== '?mode=arcadeTurboCapture'
      || !allowedPath.test(expected.pathname)
      || typeof context.captureKey !== 'string'
      || !context.captureKey.trim()) {
    throw fail('Invalid Arcade Turbo capture target', 'TARGET_CONTRACT');
  }

  const blockedHosts = new Set(['www.googletagmanager.com', 'googletagmanager.com', 'www.google-analytics.com', 'challenges.cloudflare.com', 'cdn.jsdelivr.net']);
  let initialNavigationHandled = false;
  let securityError = null;
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const headers = { ...request.headers() };
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === 'x-arena-capture-key') delete headers[key];
    }
    const isMain = request.isNavigationRequest() && request.frame() === page.mainFrame();
    if (!isMain) {
      try {
        const u = new URL(request.url());
        if (u.origin !== origin && blockedHosts.has(u.hostname)) {
          return request.abort('blockedbyclient').catch(() => {});
        }
      } catch {}
      return request.continue({ headers }).catch(() => {});
    }
    if (initialNavigationHandled || request.method() !== 'GET' || request.url() !== href) {
      securityError = fail('Blocked unauthorized navigation', 'UNAUTHORIZED_NAVIGATION');
      return request.abort('blockedbyclient');
    }
    initialNavigationHandled = true;
    headers['X-Arena-Capture-Key'] = context.captureKey;
    return request.continue({ headers });
  });

  const width = Number(context.width ?? 1280);
  const height = Number(context.height ?? 720);
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const response = await withTimeout(page.goto(href, { waitUntil: 'domcontentloaded', timeout: Math.min(20000, remaining()) }), 20000, 'navigation');
  if (securityError) throw securityError;
  if (!response || !response.ok()) throw fail('Arcade Turbo page unavailable', 'MATCH_UNAVAILABLE');

  await withTimeout(
    page.waitForFunction(() => {
      const cap = window.__candleBattleCapture;
      if (!cap || cap.format !== 'arcade_turbo') return false;
      const st = cap.getState?.();
      return st && (st.state === 'ready' || st.state === 'error' || (st.isFinished && st.moneyFlowLoaded));
    }, { polling: 100, timeout: Math.min(20000, remaining()) }),
    20000,
    'phaser'
  );

  const initial = await page.evaluate(() => window.__candleBattleCapture.getState());
  if (initial.matchId !== context.matchId) throw fail('Match id mismatch', 'MATCH_UNAVAILABLE');
  if (!initial.isFinished) throw fail('Match is not finished', 'MATCH_NOT_FINISHED');
  if (!Number.isSafeInteger(initial.historyPoints) || initial.historyPoints < 1) throw fail('History unavailable', 'HISTORY_UNAVAILABLE');
  if (initial.officialMatchValid === false) throw fail('Official match round count or score mismatch', 'OFFICIAL_MATCH_MISMATCH');
  if (!initial.moneyFlowAvailable) throw fail('Money Flow unavailable: ' + (initial.moneyFlowUnavailableReason || 'unknown'), 'MONEY_FLOW_UNAVAILABLE');
  if (initial.moneyFlowCoverage?.isSyntheticFixture === true && !context.allowSyntheticFixture) {
    throw fail('Synthetic fixture rejected for production capture', 'SYNTHETIC_REJECTED');
  }

  const contract = await page.evaluate(() => ({
    version: window.__candleBattleCapture.version,
    format: window.__candleBattleCapture.format,
    capabilities: window.__candleBattleCapture.capabilities,
  }));
  if (contract.version !== 2 || contract.format !== 'arcade_turbo' || !contract.capabilities?.includes('arcadeTurbo')) {
    throw fail('Arcade Turbo capture contract outdated', 'CAPTURE_CONTRACT_OUTDATED');
  }

  if (context.densityConfig && typeof context.densityConfig === 'object') {
    await page.evaluate((cfg) => window.__candleBattleCapture.setDensityConfig(cfg), context.densityConfig);
  }

  const segment = context.segment;
  const captureFps = Number(segment.captureFps ?? 15);
  const jpegQuality = Math.max(60, Math.min(98, Number(context.jpegQuality ?? 92)));

  await page.evaluate((seg) => window.__candleBattleCapture.prepareSegment(seg), {
    videoStartSeconds: segment.videoStartSeconds,
    videoEndSeconds: segment.videoEndSeconds,
    roundWindowSeconds: segment.roundWindowSeconds,
    finaleWindowSeconds: segment.finaleWindowSeconds,
    captureFps,
  });

  const cdp = typeof page.createCDPSession === 'function'
    ? await page.createCDPSession()
    : await page.target().createCDPSession();
  const frames = [];
  const timestamps = Array.isArray(segment.captureTimestamps) ? segment.captureTimestamps : [];
  try {
    for (let k = 0; k < timestamps.length; k++) {
      if (remaining() < 1200) {
        throw fail('Deterministic frame capture budget exhausted at ' + k + '/' + timestamps.length, 'FRAME_CAPTURE_BUDGET_EXHAUSTED');
      }
      await page.evaluate((sec) => window.__candleBattleCapture.stepTo(sec), timestamps[k]);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
      const shot = await withTimeout(
        cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: jpegQuality, fromSurface: true }),
        5000,
        'frame_screenshot'
      );
      frames.push(Buffer.from(shot.data, 'base64'));
    }
    await page.evaluate((sec) => window.__candleBattleCapture.stepTo(sec), segment.videoEndSeconds);
  } finally {
    await cdp.detach?.().catch(() => {});
  }

  const summary = await page.evaluate(({ startSec, endSec }) => {
    const cap = window.__candleBattleCapture;
    return {
      final: cap.getState(),
      metrics: cap.getPerfMetrics(),
      moneyFlowMetrics: cap.getMoneyFlowMetrics(),
      audioTimeline: cap.getAudioTimeline(startSec, endSec),
      fullAudioAudit: cap.getAudioTimeline().audit,
    };
  }, { startSec: segment.startSeconds, endSec: segment.endSeconds });

  if (Number(summary.final?.timelinePositionSeconds) < segment.videoEndSeconds - 0.2) {
    throw fail('Segment end was not reached', 'REPLAY_END_NOT_REACHED');
  }

  const headerBytes = Buffer.from(JSON.stringify({
    version: 1,
    videoFormat: 'arcade_turbo',
    segmentIndex: segment.index,
    startSeconds: segment.startSeconds,
    endSeconds: segment.endSeconds,
    captureFps,
    imageFormat: 'jpeg',
    capturedFrames: frames.length,
    width,
    height,
    ...summary,
  }), 'utf8');

  let totalBytes = 12 + headerBytes.length;
  for (const f of frames) totalBytes += 4 + f.length;
  const bundle = Buffer.allocUnsafe(totalBytes);
  bundle.write('ATBF', 0, 4, 'ascii');
  bundle.writeUInt32BE(headerBytes.length, 4);
  bundle.writeUInt32BE(frames.length, 8);
  headerBytes.copy(bundle, 12);
  let offset = 12 + headerBytes.length;
  for (const f of frames) {
    bundle.writeUInt32BE(f.length, offset);
    offset += 4;
    f.copy(bundle, offset);
    offset += f.length;
  }

  return { type: 'application/octet-stream', data: bundle };
}`;

export const arcadeTurboBrowserlessFunction = `module.exports = ${browserlessBody}`;

/**
 * Local Playwright helper for homologation & E2E verification without Browserless.
 */
export async function runArcadeTurboSegmentInPage({
    page,
    targetUrl,
    captureKey = '',
    segment,
    densityConfig = null,
    allowSyntheticFixture = false,
    waitTimeoutMs = 45000,
    imageFormat = 'png',
    prepareNavigation = true,
}) {
    if (!segment || !Array.isArray(segment.captureTimestamps) || segment.captureTimestamps.length === 0) {
        throw new Error('arcade_turbo_invalid_segment');
    }

    const isPlaywright = typeof page.setViewportSize === 'function';
    if (prepareNavigation && targetUrl) {
        if (captureKey && isPlaywright) {
            await page.setExtraHTTPHeaders({ 'X-Arena-Capture-Key': captureKey });
        }
        if (isPlaywright) {
            await page.setViewportSize({ width: 1280, height: 720 });
        } else if (typeof page.setViewport === 'function') {
            await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
        }
        await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: waitTimeoutMs });
    }

    if (isPlaywright) {
        await page.waitForFunction(() => {
            const cap = window.__candleBattleCapture;
            if (!cap || cap.format !== 'arcade_turbo') return false;
            const st = cap.getState?.();
            return st && (st.state === 'ready' || st.state === 'error' || (st.isFinished && st.moneyFlowLoaded));
        }, undefined, { timeout: waitTimeoutMs });
    } else {
        await page.waitForFunction(() => {
            const cap = window.__candleBattleCapture;
            if (!cap || cap.format !== 'arcade_turbo') return false;
            const st = cap.getState?.();
            return st && (st.state === 'ready' || st.state === 'error' || (st.isFinished && st.moneyFlowLoaded));
        }, { polling: 100, timeout: waitTimeoutMs });
    }

    const initial = await page.evaluate(() => ({
        metadata: window.__candleBattleCapture.getMetadata(),
        state: window.__candleBattleCapture.getState(),
    }));

    if (!initial.state?.isFinished) throw new Error('arcade_turbo_match_not_finished_in_page');
    if (initial.state?.officialMatchValid === false) {
        throw new Error('arcade_turbo_official_match_mismatch');
    }
    if (!initial.state?.moneyFlowAvailable) {
        throw new Error(`arcade_turbo_money_flow_unavailable:${initial.state?.moneyFlowUnavailableReason ?? 'unknown'}`);
    }
    if (initial.state?.moneyFlowCoverage?.isSyntheticFixture === true && !allowSyntheticFixture) {
        throw new Error('arcade_turbo_synthetic_fixture_not_allowed');
    }

    if (densityConfig && typeof densityConfig === 'object') {
        await page.evaluate((cfg) => window.__candleBattleCapture.setDensityConfig(cfg), densityConfig);
    }

    const prepareResult = await page.evaluate((seg) => window.__candleBattleCapture.prepareSegment(seg), {
        videoStartSeconds: segment.videoStartSeconds,
        videoEndSeconds: segment.videoEndSeconds,
        roundWindowSeconds: segment.roundWindowSeconds,
        finaleWindowSeconds: segment.finaleWindowSeconds,
        captureFps: segment.captureFps,
    });

    const frames = [];
    let lastState = null;
    for (const ts of segment.captureTimestamps) {
        lastState = await page.evaluate((sec) => window.__candleBattleCapture.stepTo(sec), ts);
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
        const shot = await page.screenshot({
            type: imageFormat === 'jpeg' ? 'jpeg' : 'png',
            ...(imageFormat === 'jpeg' ? { quality: 92 } : {}),
            clip: { x: 0, y: 0, width: 1280, height: 720 },
        });
        frames.push(Buffer.isBuffer(shot) ? shot : Buffer.from(shot));
    }
    if (segment.captureTimestamps[segment.captureTimestamps.length - 1] < segment.videoEndSeconds - 0.001) {
        lastState = await page.evaluate((sec) => window.__candleBattleCapture.stepTo(sec), segment.videoEndSeconds);
    }

    const summary = await page.evaluate(({ startSec, endSec }) => {
        const cap = window.__candleBattleCapture;
        return {
            final: cap.getState(),
            perfMetrics: cap.getPerfMetrics(),
            moneyFlowMetrics: cap.getMoneyFlowMetrics(),
            audioTimeline: cap.getAudioTimeline(startSec, endSec),
            fullAudioAudit: cap.getAudioTimeline().audit,
        };
    }, { startSec: segment.startSeconds, endSec: segment.endSeconds });

    return {
        metadata: {
            version: 1,
            videoFormat: 'arcade_turbo',
            segmentIndex: segment.index,
            startSeconds: segment.startSeconds,
            endSeconds: segment.endSeconds,
            captureFps: segment.captureFps,
            imageFormat,
            capturedFrames: frames.length,
            initialMetadata: initial.metadata,
            prepareResult,
            lastState,
            ...summary,
        },
        frames,
    };
}

export { packArcadeTurboFrameBundle };
